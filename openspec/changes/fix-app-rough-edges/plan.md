# 修手机 App 上的九处小毛病（fix-app-rough-edges）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 手机 App 不再让人以为秘书坏了：没得到回答说明原因、没网时不骗人、写一半的字不丢、问候和卡片不消失、从后台切回来就是最新的，还有几处显示上的小毛病。

**架构：** 照网页已有的做法搬，每处改在它自己那一层。聊天记录怎么合并是一个不依赖界面的函数（`chat_merge.dart`，和网页 `merge.ts` 同一套规则），原因和点数由 `ChatNotifier` 管；日历的「在取、没取到、真的没有」由 `CalendarNotifier` 管，页面只管画；登录还在但没连上是 `AuthState.offline`，路由守卫据此去新页面 `/offline`；切回来由 `main.dart` 统一发一个信号（`appReturnsProvider`），各页面自己重取。

**技术栈：** Flutter、Riverpod 2.6（StateNotifier）、go_router、dio 5、table_calendar、permission_handler；安卓原生 Kotlin 一处；网页 React 两处。不加依赖。

**规格：** `openspec/changes/fix-app-rough-edges/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/offline.html` 和 `specs/`。执行者要一起读。

## 全局约束

- **改哪里：** 手机 App（`frontend/`），网页只改 `web/src/chat/` 的问候两处，加文档。后端、数据库、部署配置一个字不动；不加依赖。
- **不弹权限框：** 从后台切回来时，日历、通知的权限一次都不申请。
- **测试账户里**不写系统日历、不排通知（`TestMode.active`）。
- **原因写给人看：** 服务端给了说明的用它的，别的用 `errorNetwork`「网络连接失败，请检查网络后重试」或 `errorGeneric`「操作失败，请稍后重试」，不露程序自己的英文。
- **文字：** 新的只有 `offlineTitle`「暂时连不上」和 `offlineKept`「你的登录还在，连上以后接着用。」，中英文 ARB 都要有；改完 ARB 跑 `flutter gen-l10n`，生成的三个 `app_localizations*.dart` 一起提交。`lib/` 里别的地方不能有中文字符串（`no_hardcoded_cjk_test.dart` 会查，注释和 `debugPrint` 除外）。
- **颜色、字号、圆角**只用 `lib/theme/app_theme.dart` 里已有的（`context.colors`、`AppText`、`AppRadius`）。
- **两边一致：** `chat_merge.dart` 和 `web/src/chat/merge.ts`、`greetings.dart` 和 `web/src/chat/greeting.ts` 是同一套规则，改一边要改另一边。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** `cd frontend`，`flutter test --no-pub`（整套约一分半）、`dart analyze .`（现在有 58 条旧提示，不能多；不用 `flutter analyze`，中文路径下会崩）。网页：`cd web`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit --force`、`./node_modules/.bin/oxlint`。同一个目录里不要同时跑两个 `flutter test`，会抢编译目录。
- **diff 代码块：** 每个任务有两段，先测试、后实现，基于上一个任务做完以后的提交。在仓库根目录用下面的命令应用，对不上时照内容手改：

```bash
# pick.sh 简报文件 第几个
awk -v n="$2" '/^```diff$/{c++; on=(c==n); next} /^```$/{on=0} on' "$1" | git apply --index -
```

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
| `providers/calendar_provider.dart` | 三种状态、晚到的不用（5），切回来、过零点（10） | 5、10 |
| `pages/calendar/calendar_page.dart`、`task_detail_page.dart` | 三种样子（5），月历中文、时间写到分、上级目标顺序（6），切回来重取（10） | 5、6、10 |
| `l10n/date_text.dart`、`pages/chat/greetings.dart`、`pages/chat/chat_page.dart`、`web/src/chat/greeting.ts`、`store.tsx` | 时间写到分，什么时候问候 | 6、10 |
| `pages/login/offline_page.dart`（新）、`providers/auth_provider.dart`、`services/api_service.dart`、`api_error.dart`、`widgets/pending_task_opener.dart`、`main.dart` | 「连不上」页；登录还在不在 | 7 |
| `pages/settings/settings_page.dart`、`providers/auth_provider.dart` | 没存上说明原因 | 8 |
| `pages/plugins/widgets/builder/builder_controller.dart` | 「更多设置」返回 | 9 |
| `providers/app_return_provider.dart`（新）、`main.dart`、`services/calendar_service.dart`、`calendar_permission.dart`、`pages/plugins/plugin_ask_page.dart`、`frontend/android/…/MainActivity.kt` | 从后台切回来；安卓日历权限 | 10 |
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
- **切走时断的，先看服务端回好没有。** 其实回好了的，直接看到回复，不写「没网」；提问页也不再问一遍。
- **切回来先确认还是同一个人登录着**（顺便把过期的令牌续好），再一起取别的。没取到隔 2 秒再试，最多 4 次：刚解锁时网络常常还没通。
- **「连不上」页切回来时连试 5 次**，每次隔 2 秒，道理一样。
- **续上了令牌、服务端还是不认的，到登录页**，不停在「连不上」页，不然永远出不来。手机里存的登录读不出来的（有的安卓换机以后会这样）也一样。
- **早上的问候没取到今天的任务，就先不说**，也不算说过，下次打开再说。以前会先记成「说过了」，那天就再也没有早上的问候。
- **刚说过「早上好」的这两小时，不接着问「进行到哪里了」。** 网页早就这样。
- **晚间总结的时间按分钟算**（以前只看小时：设成 21:30，21:00 就说了）；设在零点以后的，当天到不了，早上照常说早上好。手机和网页一样。
- **被任务详情盖着的聊天页先不问候**，回到聊天页再说，不然用户看不到就算说过了。
- **后取的先到，先取的晚到，不用晚到的。** 聊天记录、每天的任务、圆点、余额、个人资料都是。正在勾选、删除的，取回来的旧样子也照着改一遍，不会弹回去。
- **存设置以后没重取到新资料，不算没存上**；以前这种时候别的时间还会变回默认值（比如改了问候时间，睡眠时间变成 23:00），一起修了。
- **余额是负的也停用输入框**（退过款会这样）。
- **没做「重发」按钮**，和提案一样。

## 这份计划验证过什么

代码先在仓库外的副本里按任务顺序跑过，再放进仓库。数量都是实际输出：手机整套 1668 条通过（开工前 1504 条），网页 1174 条通过，类型检查和规范检查没有新的提示。

**九处都先用小测试复现过再改。** 做的过程里又重现了两处以前不知道的：安卓日历权限只要了「写」、存设置以后断网别的时间变回默认值。

**故意改坏 74 处，每一处都会被测试抓到。** 比如：晚到的旧记录盖掉新的、切回来弹日历权限、没回好也把原因收起来、过了夜还停在昨天、没网当成退出、返回掉回「选用途」。第一遍漏了 5 处，补了测试。

**安卓 14 模拟器上**：只给「写」时同步报 `Permission Denial: reading … CalendarProvider2`；换成新代码、不点任何东西，「读」自动补上，同步两次系统日历里只有一份。

**还没验证的：** 真的 iPhone 和安卓手机上的样子，放在 Task 12（模拟器连真实后端）和 5.3（主人验收）。


---

### Task 1：重取记录时合并，问候和卡片留在原处（tasks.md 1.1）

**文件：**
- 新建：`frontend/lib/providers/chat_merge.dart`
- 新建：`frontend/test/chat_keep_local_test.dart`
- 新建：`frontend/test/chat_merge_test.dart`
- 修改：`frontend/lib/models/chat_message.dart`
- 修改：`frontend/lib/providers/account_reset.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`
- 修改：`frontend/test/chat_provider_test.dart`
- 修改：`frontend/test/plugin_ask_page_test.dart`

**接口：**
- 产出：`mergeLatest(List<ChatMessage> prev, List<ChatMessage> page, {required bool initial}) → ({List<ChatMessage> messages, bool reset})`、`chatPageSize`（20）；`ChatMessage.local({role, content, inputType, greeting, dailyCard})`、`ChatMessage.asked(question)`、`isLocal`、`isAsked`；`ChatNotifier.loadHistory({bool refresh})`、`addProactiveGreeting(content)`、`addPluginDailyCards(cards)`。
- `chatProvider` 按登录的是谁重建；`account_reset.dart` 用 `ref.container` 去读、去作废依赖 `authProvider` 的几个（直接用 `ref` 会报循环依赖）。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/chat_keep_local_test.dart b/frontend/test/chat_keep_local_test.dart
new file mode 100644
index 00000000..71d3966b
--- /dev/null
+++ b/frontend/test/chat_keep_local_test.dart
@@ -0,0 +1,210 @@
+import 'dart:async';
+import 'package:flutter/material.dart';
+import 'package:flutter/services.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/main.dart';
+import 'package:mysecretary/models/plugin_page.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/chat_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/auth_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+
+const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
+
+Map<String, dynamic> _saved(int id, int role, String content, {Duration ago = Duration.zero}) => {
+      'id': '$id', 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
+      'createdAt': DateTime.now().subtract(ago).add(Duration(milliseconds: id)).toUtc().toIso8601String(),
+    };
+final _card = PluginCardRecord.fromJson(const {
+  'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]},
+});
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  late FakeHttp http; // 只用来取聊天记录
+  late List<Object> history;
+  late StreamController<Map<String, dynamic>> reply;
+  late ChatNotifier chat;
+
+  setUp(() {
+    SharedPreferences.setMockInitialValues({});
+    FlutterSecureStorage.setMockInitialValues({});
+    history = [_saved(1, 2, '早先的回复', ago: const Duration(hours: 1))];
+    http = FakeHttp()..bodyOf = (_) => history;
+    ApiService().init(httpClientAdapter: http);
+    chat = ChatNotifier(sendStream: (content, {inputType = 1, context, entry = 'chat'}) => (reply = StreamController()).stream);
+  });
+
+  Future<void> tick() => Future<void>.delayed(const Duration(milliseconds: 5));
+  List<String> seen() => [for (final m in chat.state.messages) m.isPluginDailyCard ? '卡片' : m.content];
+  /// 说一句，秘书回一句；存进服务端的是 [saves]
+  Future<void> talk(String text, String answer, List<Object> saves) async {
+    final sending = chat.sendMessage(text);
+    history = [...history, ...saves];
+    reply..add({'type': 'text', 'content': answer})..add({'type': 'done'});
+    await sending;
+  }
+
+  test('Scenario 收到问候以后说了一句：问候和卡片还在上面，下面是这句话和回复', () async {
+    await chat.loadHistory(refresh: true);
+    chat..addProactiveGreeting('早上好')..addPluginDailyCards([_card]);
+    await talk('加一条三点开会', '加好了', [_saved(2, 1, '加一条三点开会'), _saved(3, 2, '加好了')]);
+    expect(seen(), ['早先的回复', '早上好', '卡片', '加一条三点开会', '加好了']);
+    expect(chat.state.messages.last.id, '3'); // 换成服务端存的，不是两份
+  });
+
+  test('再打开聊天页（切了一次标签）：都还在', () async {
+    await chat.loadHistory(refresh: true);
+    chat..addProactiveGreeting('早上好')..addPluginDailyCards([_card]);
+    await chat.loadHistory(refresh: true);
+    expect(seen(), ['早先的回复', '早上好', '卡片']);
+  });
+
+  test('没发出去的话：后来说成了别的，它还在原处；其实存上了的只显示一份', () async {
+    await chat.loadHistory(refresh: true);
+    final failing = chat.sendMessage('没发出去的');
+    reply.add({'type': 'error', 'message': '出错了'});
+    await failing;
+    await talk('你好', '在的', [_saved(2, 1, '你好'), _saved(3, 2, '在的')]);
+    expect(seen(), ['早先的回复', '没发出去的', '你好', '在的']);
+
+    history = [...history.take(1), _saved(4, 1, '没发出去的'), _saved(5, 2, '晚到的回复'), ...history.skip(1)];
+    await chat.loadHistory(refresh: true);
+    expect(seen().where((x) => x == '没发出去的'), hasLength(1));
+  });
+
+  test('翻出来的更早的消息：说完一句还在，还能接着往上翻', () async {
+    history = [for (var i = 21; i <= 40; i++) _saved(i, 2, '第 $i 条', ago: const Duration(hours: 1))];
+    await chat.loadHistory(refresh: true);
+    chat.addProactiveGreeting('早上好');
+    final recent = history;
+    history = [for (var i = 1; i <= 20; i++) _saved(i, 2, '第 $i 条', ago: const Duration(hours: 2))];
+    await chat.loadHistory();
+    expect(http.requests.last.queryParameters['before_id'], '21');
+    history = recent.skip(2).toList();
+    await talk('你好', '在的', [_saved(41, 1, '你好'), _saved(42, 2, '在的')]);
+    expect(seen().take(2), ['第 1 条', '第 2 条']);
+    expect(seen().skip(40), ['早上好', '你好', '在的']);
+    expect(chat.state.hasMore, isTrue);
+  });
+
+  test('最上面是只在本机的（记录还空着时就问候了）：往上翻时不拿它当起点', () async {
+    history = [];
+    await chat.loadHistory(refresh: true);
+    chat.addProactiveGreeting('早上好');
+    final before = http.requests.length;
+    await chat.loadHistory();
+    expect(http.requests, hasLength(before));
+  });
+
+  test('正在回复时卡片才取回来：等回完了再放，不插在问题和回答中间', () async {
+    await chat.loadHistory(refresh: true);
+    final sending = chat.sendMessage('你好');
+    chat.addPluginDailyCards([_card]);
+    expect(seen(), ['早先的回复', '你好']);
+    history = [...history, _saved(2, 1, '你好'), _saved(3, 2, '在的')];
+    reply..add({'type': 'text', 'content': '在的'})..add({'type': 'done'});
+    await sending;
+    expect(seen(), ['早先的回复', '你好', '在的', '卡片']);
+  });
+
+  test('回完了，重取却断了网：回复还看得见', () async {
+    await chat.loadHistory(refresh: true);
+    final sending = chat.sendMessage('你好');
+    http.statusOf = (_) => 503;
+    reply..add({'type': 'text', 'content': '在的'})..add({'type': 'done'});
+    await sending;
+    expect(seen(), ['早先的回复', '你好', '在的']);
+  });
+
+  test('先取的晚到，后取的已经用上了：旧的不盖掉新的', () async {
+    final slow = Completer<void>();
+    var calls = 0;
+    http
+      ..beforeFetch = (o) async {
+        o.extra['body'] = history; // 服务端收到请求那一刻的
+        if (++calls == 1) await slow.future;
+      }
+      ..bodyOf = (o) => o.extra['body'] as Object;
+    final first = chat.loadHistory(refresh: true);
+    await tick();
+    history = [...history, _saved(2, 2, '新的')];
+    await chat.loadHistory(refresh: true);
+    slow.complete();
+    await first;
+    expect(seen(), ['早先的回复', '新的']);
+  });
+
+  test('在聊天里清空了测试数据：以前的整段不要，问候也不留', () async {
+    await chat.loadHistory(refresh: true);
+    chat.addProactiveGreeting('早上好');
+    final sending = chat.sendMessage('清理数据');
+    history = [_saved(8, 1, '清理数据'), _saved(9, 2, '清空了')];
+    reply..add({'type': 'tool_result', 'tool': 'reset_test_account'})..add({'type': 'text', 'content': '清空了'})..add({'type': 'done'});
+    await sending;
+    expect(seen(), ['清理数据', '清空了']);
+  });
+
+  test('Scenario 在别处清掉的记录：跟着没有，只在本机的还在', () async {
+    await chat.loadHistory(refresh: true);
+    chat.addProactiveGreeting('早上好');
+    history = [];
+    await chat.loadHistory(refresh: true);
+    expect(seen(), ['早上好']);
+  });
+
+  test('换了人登录：整个重来，没有上一个人的内容', () async {
+    final auth = FakeAccountAuth(testUser);
+    final container = ProviderContainer(overrides: [authProvider.overrideWith((_) => auth)]);
+    addTearDown(container.dispose);
+    container.read(chatProvider.notifier).addProactiveGreeting('早上好，小明');
+    final old = container.read(chatProvider.notifier);
+    await auth.logout();
+    expect(container.read(chatProvider).messages, isEmpty);
+    expect(identical(container.read(chatProvider.notifier), old), isFalse);
+  });
+
+  testWidgets('Scenario 切一次标签：真的 App 里问候和每日卡片都还在，也不再问候一遍', (tester) async {
+    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
+    messenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
+    addTearDown(() => messenger.setMockMethodCallHandler(_calendarChannel, null));
+    http.bodyOf = (o) => switch (o.path) {
+          '/plugins' => [
+              {'id': 'u-1', 'name': '每日一句', 'intro': '…', 'icon': {'glyph': '句', 'color': '#2563EB'}, 'needsAccount': false, 'hasDailyCard': true, 'installed': true, 'mine': true, 'needsFix': false},
+            ],
+          '/plugins/daily-cards' => [{'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}}],
+          '/chat/messages' => history,
+          _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
+        };
+    Future<void> run() async {
+      for (var i = 0; i < 30; i++) {
+        await tester.pump(const Duration(milliseconds: 50));
+      }
+    }
+
+    await tester.pumpWidget(ProviderScope(
+      overrides: [
+        // 从零点就可以问候，什么时候跑都有一句
+        authProvider.overrideWith((_) => FakeAccountAuth(testUser.copyWith(morningGreetingTime: '00:00:00'))),
+        testLanguageOverride,
+      ],
+      child: const MySecretaryApp(),
+    ));
+    await run();
+    expect(find.text('智能问候'), findsOneWidget);
+    expect(find.text('今天的卡片'), findsOneWidget);
+    await tester.tap(find.text('日历').last);
+    await run();
+    await tester.tap(find.text('聊天').last);
+    await run();
+    expect(find.text('智能问候'), findsWidgets);
+    expect(find.text('今天的卡片'), findsOneWidget);
+    await tester.pumpWidget(const SizedBox());
+    await tester.pump(const Duration(seconds: 10));
+  });
+}
diff --git a/frontend/test/chat_merge_test.dart b/frontend/test/chat_merge_test.dart
new file mode 100644
index 00000000..8b6b1d7b
--- /dev/null
+++ b/frontend/test/chat_merge_test.dart
@@ -0,0 +1,88 @@
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/chat_message.dart';
+import 'package:mysecretary/providers/chat_merge.dart';
+
+// 和网页 web/src/chat/chat.test.ts 的「mergeLatest」一一对应，改一边要改另一边
+void main() {
+  DateTime at(int minute) => DateTime.utc(2026, 12, 24, 0, minute).toLocal();
+  ChatMessage rec(String id, String content, int minute, {int role = 1}) => ChatMessage(
+        id: id, userId: 'u', role: role, content: content, inputType: 1,
+        isProactiveGreeting: false, countedInQuota: false, createdAt: at(minute),
+      );
+  ChatMessage mine(String id, String content, int minute, {int role = 1, bool greeting = false, bool card = false, bool asked = false}) => ChatMessage(
+        id: '${asked ? 'local_asked_' : 'local_'}$id', userId: '', role: role, content: content, inputType: 1,
+        isProactiveGreeting: greeting, isPluginDailyCard: card, countedInQuota: false, createdAt: at(minute),
+      );
+  List<String> order(List<ChatMessage> prev, List<ChatMessage> page, {bool initial = false}) =>
+      [for (final m in mergeLatest(prev, page, initial: initial).messages) m.id];
+  final s1 = rec('s1', '旧', 0, role: 2);
+
+  test('发送失败后同样的话重发：成功的那条认领服务端记录', () {
+    final prev = [s1, mine('1', 'q', 1), mine('2', 'q', 2), mine('3', 'r', 2, role: 2)];
+    expect(order(prev, [s1, rec('s2', 'q', 2), rec('s3', 'r', 2, role: 2)]), ['s1', 'local_1', 's2', 's3']);
+  });
+  test('前一条已存库、后一条没发出去：后一条排在后面', () {
+    expect(order([s1, mine('1', 'q1', 1), mine('2', 'q2', 2)], [s1, rec('s2', 'q1', 1)]), ['s1', 's2', 'local_2']);
+  });
+  test('这一页不满 20 条就是全部：在别处清掉的跟着去掉，还没存进服务端的留着；满一页的，更早的留着', () {
+    final prev = [s1, rec('s2', '早就说过', 1), mine('1', '没发出去', 2)];
+    expect(order(prev, []), ['local_1']);
+    expect(order(prev, [rec('s9', '清空以后说的', 5)]), ['local_1', 's9']);
+    expect(mergeLatest(prev, [], initial: false).reset, isTrue);
+    final page = [for (var i = 0; i < 20; i++) rec('p$i', 'p$i', 10 + i)];
+    expect(order([s1, page[0]], page).first, 's1');
+    expect(mergeLatest([s1, page[0]], page, initial: false).reset, isFalse);
+  });
+  test('两边接不上（离开时来了 20 条以上）：旧的整段不要，本机的放最前', () {
+    final page = [for (var i = 0; i < 20; i++) rec('p$i', 'p$i', 10 + i)];
+    expect(order([s1, mine('1', '没发出去', 2)], page).take(2), ['local_1', 'p0']);
+    expect(mergeLatest([s1], page, initial: false).reset, isTrue);
+  });
+  test('早于本机消息的同内容记录不能认领它（容许几分钟时钟偏差）', () {
+    expect(order([mine('1', 'q', 60)], [rec('s0', 'q', 0)], initial: true), ['s0', 'local_1']);
+    expect(order([mine('1', 'q', 62)], [rec('s2', 'q', 60)], initial: true), ['s2']);
+  });
+  test('记录还没取回来就说了话、出了问候：取回来的排在前面', () {
+    expect(order([mine('hi', '早上好', 1, role: 2, greeting: true), mine('1', 'q', 2)], [s1], initial: true), ['s1', 'local_hi', 'local_1']);
+    expect(order([mine('hi', '早上好', 1, role: 2, greeting: true), mine('1', 'q', 2)], [s1, rec('s2', 'q', 2)], initial: true), ['s1', 'local_hi', 's2']);
+  });
+  test('同一秒存的几条：照服务端给的先后，不打乱', () {
+    final page = [for (var i = 0; i < 40; i++) rec('p$i', 'p$i', 10)];
+    expect(order([], page), [for (var i = 0; i < 40; i++) 'p$i']);
+  });
+
+  group('插件问的那句，跟着它下面的回答走', () {
+    final prev = [s1, mine('1', '体重多少？', 1, role: 2, asked: true), mine('2', '62.4', 1)];
+    test('回答存好了：换成服务端存的那句。插件刚改了话、刚卸载的，按服务端的来', () {
+      final saved = rec('s3', '62.4', 1), reply = rec('s4', '记好了', 2, role: 2);
+      expect(order(prev, [s1, rec('s2', '体重多少？', 1, role: 2), saved, reply]), ['s1', 's2', 's3', 's4']);
+      expect(order(prev, [s1, rec('s2', '今天称了吗？', 1, role: 2), saved, reply]), ['s1', 's2', 's3', 's4']);
+      expect(order(prev, [s1, saved, reply]), ['s1', 's3', 's4']);
+    });
+    test('昨天的回答没发出去，今天又回了：昨天的两句还在原处，不插到今天的中间', () {
+      final page = [s1, rec('s2', '体重多少？', 60, role: 2), rec('s3', '63', 60), rec('s4', '记好了', 61, role: 2)];
+      expect(order(prev, page), ['s1', 'local_asked_1', 'local_2', 's2', 's3', 's4']);
+    });
+  });
+
+  group('每日卡片上面的问题，回答晚到', () {
+    final q = rec('s2', 'q', 1), a = rec('s3', 'a', 3, role: 2), card = mine('card', '', 2, role: 2, card: true);
+    test('卡片让到回答后面，问题是刚存进去的也一样', () {
+      expect(order([s1, q, card], [s1, q, a]), ['s1', 's2', 's3', 'local_card']);
+      expect(order([s1, mine('1', 'q', 1), card], [s1, q, a]), ['s1', 's2', 's3', 'local_card']);
+    });
+    test('还是没有回答，或者后面又是一个问题：不动', () {
+      expect(order([s1, q, card], [s1, q]), ['s1', 's2', 'local_card']);
+      expect(order([s1, q, card], [s1, q, rec('s4', 'q2', 4)]), ['s1', 's2', 'local_card', 's4']);
+    });
+    test('后面那句是插件又在问，不是它的回答：不动，不插到问和答的中间', () {
+      final later = [rec('s4', '体重多少？', 5, role: 2), rec('s5', '62.4', 5), rec('s6', '记好了', 6, role: 2)];
+      expect(order([s1, q, card], [s1, q, ...later]), ['s1', 's2', 'local_card', 's4', 's5', 's6']);
+    });
+    test('问候还在原来的位置；卡片之后没发出去的问题，还在卡片之后', () {
+      final hi = mine('hi', '早上好', 2, role: 2, greeting: true);
+      expect(order([s1, q, hi, card, mine('2', '没发出去', 4)], [s1, q, a]), ['s1', 's2', 'local_hi', 's3', 'local_card', 'local_2']);
+      expect(order([s1, q, hi, mine('2', '没发出去', 4)], [s1, q, a]), ['s1', 's2', 'local_hi', 'local_2', 's3']);
+    });
+  });
+}
diff --git a/frontend/test/chat_provider_test.dart b/frontend/test/chat_provider_test.dart
index 3fa32350..4bf4add4 100644
--- a/frontend/test/chat_provider_test.dart
+++ b/frontend/test/chat_provider_test.dart
@@ -9,7 +9,8 @@ import 'support/fake_http.dart';
 const _weight = ChatContext.plugin('u-1', question: '今天体重多少？');
 
 Map<String, dynamic> _saved(String id, int role, String content) =>
-    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1, 'createdAt': '2026-12-27T13:00:00.000Z'};
+    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
+     'createdAt': DateTime.now().add(Duration(milliseconds: int.parse(id))).toUtc().toIso8601String()}; // 刚存进去的
 
 void main() {
   TestWidgetsFlutterBinding.ensureInitialized();
diff --git a/frontend/test/plugin_ask_page_test.dart b/frontend/test/plugin_ask_page_test.dart
index 1202ba7c..b9dd0834 100644
--- a/frontend/test/plugin_ask_page_test.dart
+++ b/frontend/test/plugin_ask_page_test.dart
@@ -39,7 +39,8 @@ Map<String, dynamic> _plugin(String id, {String name = '体重记录', String te
     };
 
 Map<String, dynamic> _saved(String id, int role, String content) =>
-    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1, 'createdAt': '2026-12-27T13:00:00.000Z'};
+    {'id': id, 'userId': 'u', 'role': role, 'content': content, 'inputType': 1,
+     'createdAt': DateTime.now().add(Duration(milliseconds: int.parse(id))).toUtc().toIso8601String()}; // 刚存进去的
 
 void main() {
   late FakeHttp http;
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/chat_keep_local_test.dart test/chat_merge_test.dart test/chat_provider_test.dart test/plugin_ask_page_test.dart`

预期：编译不过，因为要测的东西还没有：`test/chat_merge_test.dart`、`test/chat_keep_local_test.dart`；
11 条失败，都因为还没有这个功能：

- chat_keep_local_test.dart：Scenario 收到问候以后说了一句：问候和卡片还在上面，下面是这句话和回复
- chat_keep_local_test.dart：再打开聊天页（切了一次标签）：都还在
- chat_keep_local_test.dart：没发出去的话：后来说成了别的，它还在原处；其实存上了的只显示一份
- chat_keep_local_test.dart：翻出来的更早的消息：说完一句还在，还能接着往上翻
- chat_keep_local_test.dart：最上面是只在本机的（记录还空着时就问候了）：往上翻时不拿它当起点
- chat_keep_local_test.dart：正在回复时卡片才取回来：等回完了再放，不插在问题和回答中间
- chat_keep_local_test.dart：回完了，重取却断了网：回复还看得见
- chat_keep_local_test.dart：先取的晚到，后取的已经用上了：旧的不盖掉新的
- chat_keep_local_test.dart：Scenario 在别处清掉的记录：跟着没有，只在本机的还在
- chat_keep_local_test.dart：换了人登录：整个重来，没有上一个人的内容
- chat_keep_local_test.dart：Scenario 切一次标签：真的 App 里问候和每日卡片都还在，也不再问候一遍

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/models/chat_message.dart b/frontend/lib/models/chat_message.dart
index 48db4af5..6dad93c3 100644
--- a/frontend/lib/models/chat_message.dart
+++ b/frontend/lib/models/chat_message.dart
@@ -45,9 +45,32 @@ class ChatMessage {
         isPluginDailyCard: false, // 仅客户端本地，从服务端读取的消息不会有这个字段
       );
 
+  static int _seq = 0;
+
+  /// 只在本机的一条：刚说的话、刚收完的回复、问候、每日卡片
+  factory ChatMessage.local({
+    required int role,
+    String content = '',
+    int inputType = 1,
+    bool greeting = false,
+    PluginCardRecord? dailyCard,
+  }) =>
+      ChatMessage(
+        id: '$_localPrefix${++_seq}',
+        userId: '',
+        role: role,
+        content: content,
+        inputType: inputType,
+        isProactiveGreeting: greeting,
+        isPluginDailyCard: dailyCard != null,
+        pluginCards: dailyCard == null ? null : [dailyCard],
+        countedInQuota: false,
+        createdAt: DateTime.now(),
+      );
+
   /// 秘书到点问的那句。没回之前由提问页画在最下面，回的时候先补进聊天里
   factory ChatMessage.asked(String question) => ChatMessage(
-        id: '$_askedPrefix${DateTime.now().millisecondsSinceEpoch}',
+        id: '$_askedPrefix${++_seq}',
         userId: '',
         role: 2,
         content: question,
@@ -57,7 +80,11 @@ class ChatMessage {
         createdAt: DateTime.now(),
       );
 
-  static const _askedPrefix = 'asked_';
+  static const _localPrefix = 'local_';
+  static const _askedPrefix = '${_localPrefix}asked_';
+
+  /// 只在本机，服务端还没有
+  bool get isLocal => id.startsWith(_localPrefix);
 
   /// 是不是上面这样补进来的；回复完重新取的聊天记录里，这句是服务端存的，不算
   bool get isAsked => id.startsWith(_askedPrefix);
diff --git a/frontend/lib/providers/account_reset.dart b/frontend/lib/providers/account_reset.dart
index 26a53dda..f050d43d 100644
--- a/frontend/lib/providers/account_reset.dart
+++ b/frontend/lib/providers/account_reset.dart
@@ -9,14 +9,15 @@ import 'plugins_provider.dart';
 // 语言、任务提醒状态是设备级的，不在这里；插件页是 autoDispose 的，随页面销毁。
 // 插件列表的 Notifier 一创建就会自己加载；点数和聊天历史要主动取一次。
 //
-// 注意：pluginsProvider → languageProvider → authProvider，所以 authProvider 的 ref
-// 不能直接 ref.invalidate(pluginsProvider)（Riverpod 在 debug 模式下检测到循环依赖会抛出）。
-// 改用 ref.container.invalidate 绕过 debug 断言；语义一致，仅跳过祖先链检查。
+// 注意：这几个都直接或间接看着 authProvider（登录的是谁、语言），所以 authProvider 的 ref
+// 不能直接 invalidate、read 它们（Riverpod 在 debug 模式下检测到循环依赖会抛出）。
+// 改用 ref.container 绕过 debug 断言；语义一致，仅跳过祖先链检查。
 void resetUserScopedState(Ref ref, {bool includeChat = true}) {
-  if (includeChat) ref.invalidate(chatProvider);
-  ref.invalidate(calendarProvider);
-  ref.invalidate(billingProvider);
-  ref.container.invalidate(pluginsProvider);
-  unawaited(ref.read(billingProvider.notifier).load());
-  if (includeChat) unawaited(ref.read(chatProvider.notifier).loadHistory(refresh: true));
+  final container = ref.container;
+  if (includeChat) container.invalidate(chatProvider);
+  container.invalidate(calendarProvider);
+  container.invalidate(billingProvider);
+  container.invalidate(pluginsProvider);
+  unawaited(container.read(billingProvider.notifier).load());
+  if (includeChat) unawaited(container.read(chatProvider.notifier).loadHistory(refresh: true));
 }
diff --git a/frontend/lib/providers/chat_merge.dart b/frontend/lib/providers/chat_merge.dart
new file mode 100644
index 00000000..e24e3c0b
--- /dev/null
+++ b/frontend/lib/providers/chat_merge.dart
@@ -0,0 +1,82 @@
+import 'package:flutter/foundation.dart' show mergeSort;
+import '../models/chat_message.dart';
+
+// 规则和网页 web/src/chat/merge.ts 一样，用例也一一对应：改一边要改另一边
+
+const _clockSkew = Duration(minutes: 5);
+const chatPageSize = 20;
+
+/// 第 i 句回好没有：后面那条是秘书的话。它后面几乎同一刻又是用户的话，那是插件又在问，不算
+bool _replied(List<ChatMessage> list, int i) {
+  if (i + 1 >= list.length || !list[i + 1].isAssistant) return false;
+  final next = i + 2 < list.length ? list[i + 2] : null;
+  return next == null || !next.isUser || next.createdAt.difference(list[i + 1].createdAt) >= const Duration(seconds: 1);
+}
+
+/// 把最新一页并进现有列表：留着已经翻出来的更早的消息，和只在本机的（问候、每日卡片、没发出去的话）。
+/// [initial]：以前还没取到过。两边接不上时，旧的整段不要，免得中间缺消息；不满一页就是全部，本页没有的是在别处清掉的。
+/// 返回的 reset：原来的服务端消息没留下（或本来就没有），还有没有更早的要按这一页重新判断
+({List<ChatMessage> messages, bool reset}) mergeLatest(List<ChatMessage> prev, List<ChatMessage> page, {required bool initial}) {
+  final server = prev.where((m) => !m.isLocal).toList();
+  final inPage = {for (final m in page) m.id};
+  final whole = page.length < chatPageSize;
+  final gap = server.isNotEmpty && !whole && !server.any((m) => inPage.contains(m.id));
+  final byId = {for (final m in [if (!gap && !whole) ...server, ...page]) m.id: m};
+  final merged = byId.values.toList();
+  mergeSort(merged, compare: (a, b) => a.createdAt.compareTo(b.createdAt)); // 同一刻的照原来的先后，List.sort 会打乱
+
+  // 本页里新出现的，每条最多顶替一条同内容的本机消息。从最新的认起：同样的话失败后重发，存进服务端的是后一次。
+  // 比本机消息早的不算（容许两边时钟有偏差）
+  final seen = {for (final m in server) m.id};
+  final fresh = page.where((m) => !seen.contains(m.id)).toList();
+  final matches = <String, String>{}; // 本机编号 → 顶替它的服务端编号
+  for (final m in prev.reversed) {
+    if (!m.isLocal || m.isProactiveGreeting || m.isPluginDailyCard || m.isAsked) continue;
+    final earliest = m.createdAt.subtract(_clockSkew);
+    final i = fresh.lastIndexWhere((f) => f.role == m.role && f.content == m.content && !f.createdAt.isBefore(earliest));
+    if (i >= 0) matches[m.id] = fresh.removeAt(i).id;
+  }
+  // 插件问的那句跟着下面的回答走，不按内容认：回答存好了，就换成服务端存在它前面的那条；没存好的，两句都留着
+  for (var i = 0; i + 1 < prev.length; i++) {
+    final answer = prev[i].isAsked ? matches[prev[i + 1].id] : null;
+    if (answer == null) continue;
+    final at = merged.indexWhere((m) => m.id == answer);
+    matches[prev[i].id] = merged[at > 0 ? at - 1 : 0].id;
+  }
+
+  // 紧跟在这个问题后面的回答；不是问题、还没有回答时就是它自己
+  String? answerTo(String? id) {
+    final i = merged.indexWhere((m) => m.id == id);
+    return i >= 0 && merged[i].isUser && _replied(merged, i) ? merged[i + 1].id : id;
+  }
+
+  String? anchor; // 本机消息前面最近的那条服务端消息
+  final after = <String?, List<ChatMessage>>{}, before = <String, List<ChatMessage>>{};
+  for (final m in prev) {
+    if (!m.isLocal) {
+      anchor = m.id;
+      continue;
+    }
+    if (m.isPluginDailyCard) anchor = answerTo(anchor); // 回答比卡片晚到：卡片让到它后面
+    final match = matches[m.id];
+    if (match == null) {
+      (after[anchor] ??= []).add(m);
+      continue;
+    }
+    // 第一次取到时，排在这条之前、前面没有服务端消息的，要留在它前面
+    if (initial && anchor == null && after[null] != null) before[match] = after.remove(null)!;
+    anchor = match; // 之后的本机消息排在它后面
+  }
+
+  final loose = after[null] ?? const <ChatMessage>[]; // 前面没有服务端消息的：第一次取到时排最后，否则排最前
+  return (
+    messages: [
+      // 前面那条随缺口、清空丢掉了的，放到最前
+      for (final MapEntry(key: id, value: list) in after.entries) if (id != null && !byId.containsKey(id)) ...list,
+      if (!initial) ...loose,
+      for (final m in merged) ...[...?before[m.id], m, ...?after[m.id]],
+      if (initial) ...loose,
+    ],
+    reset: gap || whole || server.isEmpty,
+  );
+}
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index 106da103..ed10b1fb 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -1,3 +1,4 @@
+import 'package:flutter/foundation.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import '../models/chat_context.dart';
 import '../models/chat_message.dart';
@@ -5,6 +6,7 @@ import '../models/plugin_page.dart';
 import '../services/api_service.dart';
 import 'auth_provider.dart';
 import 'calendar_provider.dart';
+import 'chat_merge.dart';
 
 typedef ChatSendStream = Stream<Map<String, dynamic>> Function(String content,
     {int inputType, ChatContext? context, String entry});
@@ -78,158 +80,157 @@ class ChatNotifier extends StateNotifier<ChatState> {
   // 测试账户在聊天里说「清理数据」、reset_test_account 成功之后，让点数、日历、插件重新加载
   final Future<void> Function()? onTestAccountReset;
   final ChatSendStream _sendStream;
-  Future<void> _loading = Future.value(); // 最近一次取历史
+  bool _loaded = false; // 取到过记录
+  int _asked = 0; // 第几次取最新记录
+  int _got = 0; // 用上的是第几次的
+  final _later = <ChatMessage>[]; // 正在回复时来的问候、每日卡片：回复完了再加，不插在问题和回答中间
 
-  Future<void> loadHistory({bool refresh = false}) =>
-      state.isLoading ? Future.value() : _loading = _loadHistory(refresh);
+  /// refresh：取最新的一页并进来；否则取更早的一页接在前面
+  Future<void> loadHistory({bool refresh = false}) => refresh ? _open() : _loadOlder();
 
-  Future<void> _loadHistory(bool refresh) async {
-    final before = state.messages.length;
+  Future<void> _open() async {
+    if (!_loaded) state = state.copyWith(isLoading: true);
+    try {
+      await _loadLatest();
+    } catch (e) {
+      if (mounted) state = state.copyWith(error: e.toString());
+    } finally {
+      if (mounted) state = state.copyWith(isLoading: false);
+    }
+  }
+
+  Future<void> _loadLatest() async {
+    final turn = ++_asked;
+    final List<ChatMessage> page;
+    try {
+      page = await _api.getChatHistory(limit: chatPageSize);
+    } catch (_) {
+      if (_got > turn) return; // 后发的已经取到了：先发的晚到，没取到、取到旧的都不算
+      rethrow;
+    }
+    if (_got > turn || !mounted) return;
+    _got = turn;
+    final merged = mergeLatest(state.messages, page, initial: !_loaded);
+    _loaded = true;
+    state = state.copyWith(messages: merged.messages, hasMore: merged.reset ? page.length >= chatPageSize : null);
+  }
+
+  Future<void> _loadOlder() async {
+    final first = state.messages.where((m) => !m.isLocal).firstOrNull;
+    if (state.isLoading || first == null) return;
     state = state.copyWith(isLoading: true);
     try {
-      final beforeId = refresh ? null : (state.messages.isEmpty ? null : state.messages.first.id);
-      final msgs = await _api.getChatHistory(beforeId: beforeId);
-      if (refresh) {
-        // 取的时候又说了话（从通知打开 App 就答）：历史接在前面，刚说的、正在来的回复都留着
-        state = state.copyWith(
-          messages: [...msgs, ...state.messages.skip(before)],
-          isLoading: false,
-          hasMore: msgs.length >= 20,
-          clearPendingSpeech: true,
-          clearError: true,
-        );
-      } else {
-        state = state.copyWith(
-          messages: [...msgs, ...state.messages],
-          isLoading: false,
-          hasMore: msgs.length >= 20,
-        );
-      }
+      final page = await _api.getChatHistory(beforeId: first.id, limit: chatPageSize);
+      // 等的时候列表整段换过：这一页接不上了
+      if (!mounted || state.messages.where((m) => !m.isLocal).firstOrNull?.id != first.id) return;
+      state = state.copyWith(messages: [...page, ...state.messages], hasMore: page.length >= chatPageSize);
     } catch (e) {
-      state = state.copyWith(isLoading: false, error: e.toString());
+      if (mounted) state = state.copyWith(error: e.toString());
+    } finally {
+      if (mounted) state = state.copyWith(isLoading: false);
     }
   }
 
   Future<void> sendMessage(String content,
       {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
     if (state.isStreaming) return;
-
-    // 先乐观地添加用户消息
-    final userMsg = ChatMessage(
-      id: 'temp_${DateTime.now().millisecondsSinceEpoch}',
-      userId: '',
-      role: 1,
-      content: content,
-      inputType: inputType,
-      isProactiveGreeting: false,
-      countedInQuota: true,
-      createdAt: DateTime.now(),
-    );
-
     state = state.copyWith(
+      // 先乐观地添加用户消息
       messages: [
         ...state.messages,
         if (context?.question case final question?) ChatMessage.asked(question),
-        userMsg,
+        ChatMessage.local(role: 1, content: content, inputType: inputType),
       ],
       isStreaming: true,
       streamingContent: '',
       clearStatus: true,
     );
 
-    String accumulated = '';
-    var testAccountReset = false;
+    var text = '';
+    var reset = false; // 秘书执行了清空测试数据
+    Future<void>? ended;
     try {
       await for (final chunk in _sendStream(content, inputType: inputType, context: context, entry: entry)) {
         final type = chunk['type'];
         if (type == 'text') {
-          accumulated += chunk['content'] as String? ?? '';
-          state = state.copyWith(streamingContent: accumulated, clearStatus: true);
+          text += chunk['content'] as String? ?? '';
+          if (mounted) state = state.copyWith(streamingContent: text, clearStatus: true);
         } else if (type == 'status') {
           final message = chunk['message'] as String?;
-          if (message != null && message.isNotEmpty) state = state.copyWith(statusMessage: message);
+          if (mounted && message != null && message.isNotEmpty) state = state.copyWith(statusMessage: message);
         } else if (type == 'tool_result') {
           // 服务端只在工具成功执行后才下发 tool_result
-          if (chunk['tool'] == 'reset_test_account') testAccountReset = true;
+          if (chunk['tool'] == 'reset_test_account') reset = true;
         } else if (type == 'error') {
-          final code = chunk['code'] as String?;
-          state = state.copyWith(
-            isStreaming: false,
-            streamingContent: '',
-            error: chunk['message'] as String?,
-            errorCode: code,
-            clearStatus: true,
-            completedReplies: state.completedReplies + 1,
-          );
-          return;
+          ended = _end(text, reset: reset, error: chunk['message'] as String?, errorCode: chunk['code'] as String?);
+          break;
         } else if (type == 'done') {
-          // 停止流式，记录待播报内容，再刷新历史
-          state = state.copyWith(
-            isStreaming: false,
-            streamingContent: '',
-            pendingSpeech: accumulated.isNotEmpty ? accumulated : null,
-            clearError: true,
-            clearStatus: true,
-            completedReplies: state.completedReplies + 1,
-          );
-          await _loading; // 还有没取完的：那一次里没有这条回复，等它到了再取
-          await loadHistory(refresh: true);
-          await onMessageDone?.call();
-          if (testAccountReset) await onTestAccountReset?.call();
-          return;
+          ended = _end(text, reset: reset, finished: true);
+          break;
         }
       }
     } catch (e) {
-      state = state.copyWith(
-        isStreaming: false,
-        streamingContent: '',
-        error: e.toString(),
-        clearStatus: true,
-        completedReplies: state.completedReplies + 1,
-      );
+      ended ??= _end(text, reset: reset, error: e.toString());
     }
+    await ended;
+  }
+
+  /// 一句话有了结果
+  Future<void> _end(String text, {required bool reset, bool finished = false, String? error, String? errorCode}) async {
+    if (!mounted) return; // 换了账户：别再替原来的聊天去取新账户的
+    final replied = finished && text.isNotEmpty;
+    // 清空了测试数据的，以前的整段不要，下面按服务端现有的重读
+    if (reset) {
+      _loaded = false;
+      _later.clear();
+    }
+    state = state.copyWith(
+      // 先把回复留在列表里，重取失败也看得见
+      messages: reset ? const [] : [...state.messages, if (replied) ChatMessage.local(role: 2, content: text)],
+      isStreaming: false,
+      streamingContent: '',
+      pendingSpeech: replied ? text : null,
+      error: error,
+      errorCode: errorCode,
+      clearStatus: true,
+      completedReplies: state.completedReplies + 1,
+    );
+    if (finished || reset) {
+      await _open();
+      try {
+        await onMessageDone?.call();
+      } catch (e) {
+        debugPrint('回复结束后同步日历失败: $e'); // 回复本身没有问题，不算没得到回答
+      }
+      if (reset) await onTestAccountReset?.call();
+    }
+    if (!mounted || state.isStreaming) return; // 重取时又问了一句，等那一句
+    _add(_later.toList());
+    _later.clear();
   }
 
   void consumePendingSpeech() {
     state = state.copyWith(clearPendingSpeech: true);
   }
 
-  void addProactiveGreeting(String content) {
-    final msg = ChatMessage(
-      id: 'greeting_${DateTime.now().millisecondsSinceEpoch}',
-      userId: '',
-      role: 2,
-      content: content,
-      inputType: 1,
-      isProactiveGreeting: true,
-      countedInQuota: false,
-      createdAt: DateTime.now(),
-    );
-    state = state.copyWith(messages: [...state.messages, msg]);
+  void _add(List<ChatMessage> messages) {
+    if (messages.isEmpty) return;
+    if (state.isStreaming) {
+      _later.addAll(messages);
+    } else {
+      state = state.copyWith(messages: [...state.messages, ...messages]);
+    }
   }
 
+  void addProactiveGreeting(String content) => _add([ChatMessage.local(role: 2, content: content, greeting: true)]);
+
   /// 每日卡片：每张卡片作为独立的本地助手消息加入列表，不设 pendingSpeech，TTS 不会播报
-  void addPluginDailyCards(List<PluginCardRecord> cards) {
-    if (cards.isEmpty) return;
-    final messages = cards
-        .map((record) => ChatMessage(
-              id: 'daily_card_${record.pluginId}_${DateTime.now().millisecondsSinceEpoch}',
-              userId: '',
-              role: 2,
-              content: '',
-              inputType: 1,
-              isProactiveGreeting: false,
-              isPluginDailyCard: true,
-              pluginCards: [record],
-              countedInQuota: false,
-              createdAt: DateTime.now(),
-            ))
-        .toList();
-    state = state.copyWith(messages: [...state.messages, ...messages]);
-  }
+  void addPluginDailyCards(List<PluginCardRecord> cards) =>
+      _add([for (final card in cards) ChatMessage.local(role: 2, dailyCard: card)]);
 }
 
 final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
+  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：列表里有只在本机的消息，不能留给下一个人
   return ChatNotifier(
     onMessageDone: () async {
       await ref.read(calendarProvider.notifier).syncToday();
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1529 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "聊天记录重取时合并：问候、每日卡片、没发出去的话留在原处"
```

### Task 2：没得到回答时写明原因（tasks.md 1.2）

**文件：**
- 新建：`frontend/test/chat_failure_reason_test.dart`
- 修改：`frontend/lib/pages/chat/widgets/chat_message_list.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`

**接口：**
- 用到：任务 1 的 `ChatMessage.local`、`loadHistory(refresh: true)`。
- 产出：`ChatState.error`（最近那句为什么没得到回答，写给人看的）、`errorCode`（`insufficient_credits` 时 `error` 是空的）、`loadError`（记录为什么没取到）；`copyWith` 的 `clearError`、`clearLoadError`。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/chat_failure_reason_test.dart b/frontend/test/chat_failure_reason_test.dart
new file mode 100644
index 00000000..922fafe5
--- /dev/null
+++ b/frontend/test/chat_failure_reason_test.dart
@@ -0,0 +1,196 @@
+import 'dart:async';
+import 'dart:io';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/l10n/app_language.dart';
+import 'package:mysecretary/models/plugin_page.dart';
+import 'package:mysecretary/pages/chat/widgets/chat_message_list.dart';
+import 'package:mysecretary/pages/chat/widgets/inline_chat.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/chat_provider.dart';
+import 'package:mysecretary/providers/plugins_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/theme/app_theme.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/auth_fakes.dart';
+import 'support/builder_host.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+
+const _network = '网络连接失败，请检查网络后重试';
+DioException _offline() => DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: 'offline');
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  late FakeHttp http;
+  late Stream<Map<String, dynamic>> Function() stream;
+  late ChatNotifier chat;
+  Future<void> Function()? afterReply;
+
+  setUp(() {
+    SharedPreferences.setMockInitialValues({});
+    FlutterSecureStorage.setMockInitialValues({});
+    AppLanguage.current = 'zh';
+    http = FakeHttp()..body = [{'id': '1', 'role': 2, 'content': '早先的回复', 'createdAt': '2026-12-01T00:00:00Z'}];
+    ApiService().init(httpClientAdapter: http);
+    afterReply = null;
+    chat = ChatNotifier(
+      sendStream: (content, {inputType = 1, context, entry = 'chat'}) => stream(),
+      onMessageDone: () async => afterReply?.call(),
+    );
+  });
+
+  Stream<Map<String, dynamic>> gives(List<Map<String, dynamic>> chunks, [Object? error]) async* {
+    yield* Stream.fromIterable(chunks);
+    if (error != null) throw error;
+  }
+  (bool, String?) result() => (chat.state.isStreaming, chat.state.error);
+
+  group('原因写给人看', () {
+    test('Scenario 没网时发消息', () async {
+      stream = () => gives([], _offline());
+      await chat.sendMessage('明天三点开会');
+      expect(result(), (false, _network));
+      expect(chat.state.messages.last.content, '明天三点开会');
+    });
+    test('Scenario 凌晨排期时段：用服务端给的说明', () async {
+      http
+        ..statusOf = ((_) => 403)
+        ..body = {'message': '正在为你计算今天的安排，5 点以后再来'};
+      final real = ChatNotifier();
+      await real.sendMessage('在吗');
+      expect(real.state.error, '正在为你计算今天的安排，5 点以后再来');
+    });
+    test('服务端出错，没有说明：写统一的提示，不露英文报错', () async {
+      http
+        ..statusOf = ((_) => 502)
+        ..body = '<html>Bad Gateway</html>';
+      final real = ChatNotifier();
+      await real.sendMessage('在吗');
+      expect(real.state.error, '操作失败，请稍后重试');
+    });
+    test('回到一半，读到系统自己的英文错误：也是网络断了', () async {
+      stream = () => gives([{'type': 'text', 'content': '好的'}], const HttpException('Connection closed while receiving data'));
+      await chat.sendMessage('在吗');
+      expect(result(), (false, _network));
+      expect(chat.state.streamingContent, '');
+    });
+    test('Scenario 回到一半断了，没有说回完了：停下，写原因，还能再发', () async {
+      stream = () => gives([{'type': 'text', 'content': '好的'}]);
+      await chat.sendMessage('在吗');
+      expect(result(), (false, _network));
+      stream = () => gives([{'type': 'text', 'content': '在'}, {'type': 'done'}]);
+      await chat.sendMessage('再发一句');
+      expect(result(), (false, null));
+      expect(chat.state.messages.where((m) => m.content == '再发一句'), hasLength(1));
+    });
+    test('服务端用流说出错了：用它的说明；没给说明的写统一的提示', () async {
+      stream = () => gives([{'type': 'error', 'message': 'LLM 服务调用失败，请稍后重试'}]);
+      await chat.sendMessage('在吗');
+      expect(chat.state.error, 'LLM 服务调用失败，请稍后重试');
+      stream = () => gives([{'type': 'error'}]);
+      await chat.sendMessage('在吗');
+      expect(chat.state.error, '操作失败，请稍后重试');
+    });
+    test('点数不足：只有横幅，不写原因', () async {
+      stream = () => gives([{'type': 'error', 'code': 'insufficient_credits'}]);
+      await chat.sendMessage('在吗');
+      expect([chat.state.error, chat.state.errorCode], [null, 'insufficient_credits']);
+    });
+    test('回复好了，只是随后同步日历没成：不算没得到回答', () async {
+      afterReply = () async => throw _offline();
+      stream = () => gives([{'type': 'text', 'content': '好'}, {'type': 'done'}]);
+      await chat.sendMessage('在吗');
+      expect(result(), (false, null));
+      expect(chat.state.completedReplies, 1);
+    });
+  });
+
+  test('原因留到再发一句、重新打开聊天页；中间来了问候也还在', () async {
+    stream = () => gives([], _offline());
+    await chat.sendMessage('在吗');
+    chat..addProactiveGreeting('早上好')..consumePendingSpeech();
+    expect(chat.state.error, _network);
+    await chat.loadHistory(refresh: true);
+    expect(chat.state.error, isNull);
+    await chat.sendMessage('在吗');
+    final hold = StreamController<Map<String, dynamic>>();
+    stream = () => hold.stream;
+    unawaited(chat.sendMessage('再说一句'));
+    expect(result(), (true, null));
+  });
+  test('记录没取到：写原因，原来的还在；取到了就收起来，翻更早的也一样', () async {
+    await chat.loadHistory(refresh: true);
+    http.statusOf = (_) => 503;
+    await chat.loadHistory(refresh: true);
+    expect([chat.state.loadError, chat.state.messages.length, chat.state.isLoading], ['操作失败，请稍后重试', 1, false]);
+    http.statusOf = (_) => 200;
+    await chat.loadHistory(refresh: true);
+    expect(chat.state.loadError, isNull);
+    http.statusOf = (_) => 503;
+    await chat.loadHistory();
+    expect(chat.state.loadError, '操作失败，请稍后重试');
+  });
+
+  group('画在哪里', () {
+    Future<void> pump(WidgetTester tester, Widget body, {Locale locale = testZh}) async {
+      await tester.pumpWidget(ProviderScope(
+        overrides: [
+          authProvider.overrideWith((_) => LoggedInAuth()),
+          chatProvider.overrideWith((_) => chat),
+          pluginsProvider.overrideWith((_) => FakePlugins()),
+        ],
+        child: testMaterialApp(theme: AppTheme.light, locale: locale, home: Scaffold(body: body)),
+      ));
+      await tester.pump();
+    }
+    final list = ScrollController();
+    double top(WidgetTester tester, String text) => tester.getTopLeft(find.text(text)).dy;
+
+    testWidgets('就在没得到回答的那句下面；后来又来了每日卡片，也还在那句下面', (tester) async {
+      await tester.runAsync(() => chat.loadHistory(refresh: true));
+      stream = () => gives([], _offline());
+      await tester.runAsync(() => chat.sendMessage('明天三点开会'));
+      chat.addPluginDailyCards([PluginCardRecord.fromJson(const {'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}})]);
+      await pump(tester, ChatMessageList(controller: list));
+      expect(top(tester, _network), inInclusiveRange(top(tester, '明天三点开会'), top(tester, '今天的卡片')));
+      expect(tester.widget<Text>(find.text(_network)).style!.color, AppColors.light.danger);
+      expect(find.text('重试'), findsNothing);
+    });
+    testWidgets('聊天记录没取到：写在最下面，点「重试」再取', (tester) async {
+      http.statusOf = (_) => 503;
+      await tester.runAsync(() => chat.loadHistory(refresh: true));
+      await pump(tester, ChatMessageList(controller: list));
+      expect(find.text('操作失败，请稍后重试'), findsOneWidget);
+      http.statusOf = (_) => 200;
+      await tester.runAsync(() async {
+        await tester.tap(find.text('重试'));
+        await Future<void>.delayed(const Duration(milliseconds: 20));
+      });
+      await tester.pump();
+      expect(find.text('操作失败，请稍后重试'), findsNothing);
+      expect(find.text('早先的回复'), findsOneWidget);
+    });
+    testWidgets('Scenario 在日历页的聊天框里没发出去：展开的对话里也写着', (tester) async {
+      stream = () => gives([], _offline());
+      await pump(tester, Column(mainAxisAlignment: MainAxisAlignment.end, children: [
+        InlineChat(hintText: '跟秘书说说这一天…', contextBuilder: () => null, maxPanelHeight: 300, entry: 'calendar_inline'),
+      ]));
+      await tester.enterText(find.byKey(const Key('chat-input')), '明天三点开会');
+      await tester.tap(find.byKey(const Key('chat-send')));
+      await tester.pumpAndSettle();
+      expect(top(tester, _network), greaterThan(top(tester, '明天三点开会')));
+    });
+    testWidgets('英文界面', (tester) async {
+      AppLanguage.current = 'en';
+      addTearDown(() => AppLanguage.current = 'zh');
+      stream = () => gives([], _offline());
+      await tester.runAsync(() => chat.sendMessage('hi'));
+      await pump(tester, ChatMessageList(controller: list), locale: testEn);
+      expect(find.text(enL10n.errorNetwork), findsOneWidget);
+    });
+  });
+}
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/chat_failure_reason_test.dart`

预期：编译不过，因为要测的东西还没有：`test/chat_failure_reason_test.dart`

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/chat/widgets/chat_message_list.dart b/frontend/lib/pages/chat/widgets/chat_message_list.dart
index a4b00670..3da25a4a 100644
--- a/frontend/lib/pages/chat/widgets/chat_message_list.dart
+++ b/frontend/lib/pages/chat/widgets/chat_message_list.dart
@@ -1,7 +1,9 @@
 import 'package:flutter/material.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import '../../../models/chat_message.dart';
+import '../../../l10n/l10n_ext.dart';
 import '../../../providers/chat_provider.dart';
+import '../../../theme/app_theme.dart';
 import 'message_bubble.dart';
 
 // 聊天记录列表：最新的在底部，向上滑到头加载更早的，来了新消息自动滚到底。聊天页、提问页和日历页、详情页的聊天面板共用
@@ -27,14 +29,25 @@ class ChatMessageList extends ConsumerWidget {
     });
 
     final messages = state.messages;
-    // reverse=true: index 0 = newest (visually at bottom).
-    // The plugin's question comes first, then the streaming bubble; the loading spinner is last.
-    // Load-more triggers when user scrolls to the visual top (pixels <= 60
-    // in reverse means the old-messages end, i.e. maxScrollExtent end).
-    final asked = question == null ? null : ChatMessage.asked(question!);
-    final streamingAt = asked == null ? 0 : 1;
-    final messagesAt = streamingAt + (state.isStreaming ? 1 : 0);
-    final itemCount = messages.length + messagesAt + (state.isLoading ? 1 : 0);
+    // 没得到回答的是最近说的那句，原因紧跟在它下面：后来的问候、每日卡片在更下面
+    final failed = state.error == null ? -1 : messages.lastIndexWhere((m) => m.isUser);
+    // reverse=true：第一行在最底下。插件在问的那句在最下面，往上是取不到记录的原因、正在来的回复、消息，转圈在最上面
+    final rows = <Widget Function()>[
+      if (question case final asked?) () => MessageBubble(message: ChatMessage.asked(asked)),
+      if (state.loadError case final reason?)
+        () => _Reason(reason, onRetry: () => ref.read(chatProvider.notifier).loadHistory(refresh: true)),
+      if (state.isStreaming)
+        () => MessageBubble(message: ChatMessage.local(role: 2, content: state.streamingContent), isStreaming: true),
+      for (var i = messages.length - 1; i >= 0; i--) ...[
+        if (i == failed) () => _Reason(state.error!),
+        () => MessageBubble(message: messages[i]),
+      ],
+      if (state.isLoading)
+        () => const Padding(
+              padding: EdgeInsets.all(12),
+              child: Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))),
+            ),
+    ];
     return NotificationListener<ScrollNotification>(
       onNotification: (n) {
         if (n is ScrollEndNotification &&
@@ -49,36 +62,32 @@ class ChatMessageList extends ConsumerWidget {
         controller: controller,
         reverse: true,
         padding: const EdgeInsets.symmetric(vertical: 8),
-        itemCount: itemCount,
-        itemBuilder: (ctx, i) {
-          // i=0 is the newest item (visually at bottom)
-          if (asked != null && i == 0) return MessageBubble(message: asked);
-          if (state.isStreaming && i == streamingAt) {
-            return MessageBubble(
-              message: ChatMessage(
-                id: 'streaming',
-                userId: '',
-                role: 2,
-                content: state.streamingContent,
-                inputType: 1,
-                isProactiveGreeting: false,
-                countedInQuota: false,
-                createdAt: DateTime.now(),
-              ),
-              isStreaming: true,
-            );
-          }
-          final msgIndex = messages.length - 1 - (i - messagesAt);
-          if (msgIndex >= 0 && msgIndex < messages.length) {
-            return MessageBubble(message: messages[msgIndex]);
-          }
-          // loading indicator at the visual top
-          return const Padding(
-            padding: EdgeInsets.all(12),
-            child: Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))),
-          );
-        },
+        itemCount: rows.length,
+        itemBuilder: (_, i) => rows[i](),
       ),
     );
   }
 }
+
+/// 一句话没得到回答、聊天记录没取到的原因。前一种和用户的气泡右边对齐，后一种有「重试」
+class _Reason extends StatelessWidget {
+  const _Reason(this.text, {this.onRetry});
+
+  final String text;
+  final VoidCallback? onRetry;
+
+  @override
+  Widget build(BuildContext context) {
+    final reason = Text(text, style: AppText.caption.copyWith(color: context.colors.danger));
+    if (onRetry == null) {
+      return Padding(padding: const EdgeInsets.fromLTRB(52, 0, 52, 4), child: Align(alignment: Alignment.centerRight, child: reason));
+    }
+    return Padding(
+      padding: const EdgeInsets.only(left: 16, right: 4),
+      child: Row(children: [
+        Flexible(child: reason),
+        TextButton(onPressed: onRetry, child: Text(context.l10n.commonRetry)),
+      ]),
+    );
+  }
+}
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index ed10b1fb..812ac17c 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -1,8 +1,11 @@
+import 'package:dio/dio.dart';
 import 'package:flutter/foundation.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
+import '../l10n/app_language.dart';
 import '../models/chat_context.dart';
 import '../models/chat_message.dart';
 import '../models/plugin_page.dart';
+import '../services/api_error.dart';
 import '../services/api_service.dart';
 import 'auth_provider.dart';
 import 'calendar_provider.dart';
@@ -16,8 +19,9 @@ class ChatState {
   final bool isLoading;
   final bool isStreaming;
   final String streamingContent;
-  final String? error;
-  final String? errorCode; // e.g. 'insufficient_credits'
+  final String? error; // 最近说的那句为什么没得到回答，写给用户看的
+  final String? errorCode; // e.g. 'insufficient_credits'，这种用横幅说明，error 是空的
+  final String? loadError; // 聊天记录为什么没取到，取到就清掉
   final bool hasMore;
   final String? pendingSpeech; // 流式完成后待播报的文字，消费后置 null
   final String? statusMessage; // 联网搜索等进度提示，只在流式期间显示在顶部状态行
@@ -31,6 +35,7 @@ class ChatState {
     this.streamingContent = '',
     this.error,
     this.errorCode,
+    this.loadError,
     this.hasMore = true,
     this.pendingSpeech,
     this.statusMessage,
@@ -48,12 +53,14 @@ class ChatState {
     String? streamingContent,
     String? error,
     String? errorCode,
+    String? loadError,
     bool? hasMore,
     String? pendingSpeech,
     String? statusMessage,
     int? completedReplies,
     bool clearPendingSpeech = false,
     bool clearError = false,
+    bool clearLoadError = false,
     bool clearStatus = false,
   }) =>
       ChatState(
@@ -61,8 +68,9 @@ class ChatState {
         isLoading: isLoading ?? this.isLoading,
         isStreaming: isStreaming ?? this.isStreaming,
         streamingContent: streamingContent ?? this.streamingContent,
-        error: clearError ? null : error,
-        errorCode: clearError ? null : errorCode,
+        error: clearError ? null : (error ?? this.error),
+        errorCode: clearError ? null : (errorCode ?? this.errorCode),
+        loadError: clearLoadError ? null : (loadError ?? this.loadError),
         hasMore: hasMore ?? this.hasMore,
         pendingSpeech: clearPendingSpeech ? null : (pendingSpeech ?? this.pendingSpeech),
         statusMessage: clearStatus ? null : (statusMessage ?? this.statusMessage),
@@ -86,14 +94,18 @@ class ChatNotifier extends StateNotifier<ChatState> {
   final _later = <ChatMessage>[]; // 正在回复时来的问候、每日卡片：回复完了再加，不插在问题和回答中间
 
   /// refresh：取最新的一页并进来；否则取更早的一页接在前面
-  Future<void> loadHistory({bool refresh = false}) => refresh ? _open() : _loadOlder();
+  Future<void> loadHistory({bool refresh = false}) {
+    if (!refresh) return _loadOlder();
+    if (!state.isStreaming) state = state.copyWith(clearError: true); // 重新打开聊天页，上一句的原因收起来
+    return _reload();
+  }
 
-  Future<void> _open() async {
+  Future<void> _reload() async {
     if (!_loaded) state = state.copyWith(isLoading: true);
     try {
       await _loadLatest();
     } catch (e) {
-      if (mounted) state = state.copyWith(error: e.toString());
+      if (mounted) state = state.copyWith(loadError: _reasonOf(e));
     } finally {
       if (mounted) state = state.copyWith(isLoading: false);
     }
@@ -112,7 +124,11 @@ class ChatNotifier extends StateNotifier<ChatState> {
     _got = turn;
     final merged = mergeLatest(state.messages, page, initial: !_loaded);
     _loaded = true;
-    state = state.copyWith(messages: merged.messages, hasMore: merged.reset ? page.length >= chatPageSize : null);
+    state = state.copyWith(
+      messages: merged.messages,
+      hasMore: merged.reset ? page.length >= chatPageSize : null,
+      clearLoadError: true,
+    );
   }
 
   Future<void> _loadOlder() async {
@@ -123,9 +139,13 @@ class ChatNotifier extends StateNotifier<ChatState> {
       final page = await _api.getChatHistory(beforeId: first.id, limit: chatPageSize);
       // 等的时候列表整段换过：这一页接不上了
       if (!mounted || state.messages.where((m) => !m.isLocal).firstOrNull?.id != first.id) return;
-      state = state.copyWith(messages: [...page, ...state.messages], hasMore: page.length >= chatPageSize);
+      state = state.copyWith(
+        messages: [...page, ...state.messages],
+        hasMore: page.length >= chatPageSize,
+        clearLoadError: true,
+      );
     } catch (e) {
-      if (mounted) state = state.copyWith(error: e.toString());
+      if (mounted) state = state.copyWith(loadError: _reasonOf(e));
     } finally {
       if (mounted) state = state.copyWith(isLoading: false);
     }
@@ -144,6 +164,8 @@ class ChatNotifier extends StateNotifier<ChatState> {
       isStreaming: true,
       streamingContent: '',
       clearStatus: true,
+      clearError: true,
+      clearLoadError: true,
     );
 
     var text = '';
@@ -162,7 +184,9 @@ class ChatNotifier extends StateNotifier<ChatState> {
           // 服务端只在工具成功执行后才下发 tool_result
           if (chunk['tool'] == 'reset_test_account') reset = true;
         } else if (type == 'error') {
-          ended = _end(text, reset: reset, error: chunk['message'] as String?, errorCode: chunk['code'] as String?);
+          final code = chunk['code'] as String?;
+          final reason = code == 'insufficient_credits' ? null : chunk['message'] as String? ?? currentL10n().errorGeneric;
+          ended = _end(text, reset: reset, error: reason, errorCode: code);
           break;
         } else if (type == 'done') {
           ended = _end(text, reset: reset, finished: true);
@@ -170,11 +194,15 @@ class ChatNotifier extends StateNotifier<ChatState> {
         }
       }
     } catch (e) {
-      ended ??= _end(text, reset: reset, error: e.toString());
+      ended ??= _end(text, reset: reset, error: _reasonOf(e));
     }
-    await ended;
+    await (ended ?? _end(text, reset: reset, error: currentL10n().errorNetwork)); // 断在半路，没有说回完了
   }
 
+  /// 服务端答复了的用它的说明；没有答复的（没网、超时、读到一半断了，抛的是系统自己的英文错误）都是网络的事
+  String _reasonOf(Object error) =>
+      error is DioException && error.response != null ? errorMessageOf(error) : currentL10n().errorNetwork;
+
   /// 一句话有了结果
   Future<void> _end(String text, {required bool reset, bool finished = false, String? error, String? errorCode}) async {
     if (!mounted) return; // 换了账户：别再替原来的聊天去取新账户的
@@ -196,7 +224,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
       completedReplies: state.completedReplies + 1,
     );
     if (finished || reset) {
-      await _open();
+      await _reload();
       try {
         await onMessageDone?.call();
       } catch (e) {
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1543 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "没得到回答时，在那句话下面写明原因"
```

### Task 3：没发出去的字留着（tasks.md 1.3）

**文件：**
- 新建：`frontend/lib/providers/chat_draft_provider.dart`
- 新建：`frontend/test/chat_draft_test.dart`
- 修改：`frontend/lib/pages/calendar/calendar_page.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`
- 修改：`frontend/lib/pages/chat/widgets/chat_composer.dart`
- 修改：`frontend/lib/pages/chat/widgets/inline_chat.dart`
- 修改：`frontend/test/support/auth_fakes.dart`

**接口：**
- 产出：`chatDraftProvider`（`ChatDraft { String text; final VoiceDraft voice }`）；`ChatComposer.keepsDraft`、`InlineChat.keepsDraft`，聊天页和日历页传 `true`。
- 测试用的 `testAccountUser` 多一个 `id`。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/chat_draft_test.dart b/frontend/test/chat_draft_test.dart
new file mode 100644
index 00000000..d1e2dd07
--- /dev/null
+++ b/frontend/test/chat_draft_test.dart
@@ -0,0 +1,187 @@
+import 'package:flutter/material.dart';
+import 'package:flutter/services.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:go_router/go_router.dart';
+import 'package:mysecretary/main.dart';
+import 'package:mysecretary/pages/calendar/task_detail_page.dart';
+import 'package:mysecretary/pages/chat/widgets/chat_composer.dart';
+import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/chat_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/services/speech_output.dart';
+import 'package:mysecretary/services/voice/voice_input_controller.dart';
+import 'package:mysecretary/services/voice/voice_protocol.dart';
+import 'package:mysecretary/theme/app_theme.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/auth_fakes.dart';
+import 'support/chat_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/task_fixtures.dart';
+import 'support/voice_fakes.dart';
+
+const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
+
+class _SwitchingAuth extends LoggedInAuth {
+  void becomes(String id) => state = AuthState(user: testAccountUser(isTest: true, id: id));
+}
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  final input = find.byKey(const Key('chat-input'));
+  final send = find.byKey(const Key('chat-send'));
+  String text(WidgetTester tester) => tester.widget<TextField>(input.last).controller!.text;
+
+  group('真的 App 里', () {
+    late FakeChatNotifier chat;
+    late _SwitchingAuth auth;
+
+    setUp(() {
+      SharedPreferences.setMockInitialValues({});
+      FlutterSecureStorage.setMockInitialValues({});
+      ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = (o) => switch (o.path) {
+            '/plugins' || '/plugins/daily-cards' || '/chat/messages' => <Object>[],
+            '/tasks/1' => {...taskToJson(makeTask(id: '1')), 'ancestors': []},
+            _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
+          });
+      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
+      chat = FakeChatNotifier();
+      auth = _SwitchingAuth();
+    });
+    tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null));
+
+    Future<void> run(WidgetTester tester) async {
+      for (var i = 0; i < 12; i++) {
+        await tester.pump(const Duration(milliseconds: 50));
+      }
+    }
+    Future<void> open(WidgetTester tester) async {
+      await tester.pumpWidget(ProviderScope(
+        overrides: [authProvider.overrideWith((_) => auth), chatProvider.overrideWith((_) => chat), testLanguageOverride],
+        child: const MySecretaryApp(),
+      ));
+      await run(tester);
+    }
+    Future<void> tab(WidgetTester tester, String name) async {
+      await tester.tap(find.text(name).last);
+      await run(tester);
+    }
+
+    testWidgets('Scenario 写到一半去看日历：回来还在；日历的输入框里也是这些字', (tester) async {
+      await open(tester);
+      await tester.enterText(input, '后天下午跟');
+      await tab(tester, '日历');
+      expect(text(tester), '后天下午跟');
+      await tab(tester, '聊天');
+      expect(text(tester), '后天下午跟');
+      await tab(tester, '我的');
+      await tab(tester, '聊天');
+      expect(text(tester), '后天下午跟');
+    });
+    testWidgets('Scenario 在日历里接着写：在那里发出去，聊天页是空的', (tester) async {
+      await open(tester);
+      await tester.enterText(input, '后天下午跟');
+      await tab(tester, '日历');
+      await tester.enterText(input, '后天下午跟张三开会');
+      await tester.tap(send);
+      await run(tester);
+      expect(chat.sent.single.content, '后天下午跟张三开会');
+      await tab(tester, '聊天');
+      expect(text(tester), '');
+    });
+    testWidgets('Scenario 换了账户：输入框是空的，正开着的也马上清掉', (tester) async {
+      await open(tester);
+      await tester.enterText(input, '写到一半');
+      auth.becomes('t1');
+      await run(tester);
+      expect(text(tester), '');
+      await tab(tester, '日历');
+      expect(text(tester), '');
+    });
+    testWidgets('任务详情的输入框不带这份字，写了也不带走', (tester) async {
+      await open(tester);
+      await tester.enterText(input, '写到一半');
+      final router = GoRouter.of(tester.element(input));
+      router.push('/task/1');
+      await run(tester);
+      final here = find.descendant(of: find.byType(TaskDetailPage), matching: input);
+      expect(tester.widget<TextField>(here).controller!.text, '');
+      await tester.enterText(here, '推迟一小时');
+      router.pop();
+      await run(tester);
+      expect(text(tester), '写到一半');
+    });
+  });
+
+  group('说话说出来的', () {
+    late FakeChatNotifier chat;
+    late FakeConnector connector;
+    late ProviderContainer container;
+    setUp(() {
+      chat = FakeChatNotifier();
+      connector = FakeConnector();
+      container = ProviderContainer(overrides: [
+        authProvider.overrideWith((_) => LoggedInAuth()),
+        chatProvider.overrideWith((_) => chat),
+        speechOutputProvider.overrideWithValue(FakeSpeech()),
+      ]);
+    });
+    tearDown(() => container.dispose());
+
+    // 每次换一个 key：上一个输入框销毁，再开一个新的，和切标签一样
+    Future<void> show(WidgetTester tester, String key) async {
+      await tester.pumpWidget(UncontrolledProviderScope(
+        container: container,
+        child: testMaterialApp(theme: AppTheme.light, home: Scaffold(body: Align(
+          alignment: Alignment.bottomCenter,
+          child: ChatComposer(
+            key: ValueKey(key), keepsDraft: true,
+            voiceFactory: () => VoiceInputController(capture: FakeCapture(), connector: connector, tokens: FakeTokens()),
+          ),
+        ))),
+      ));
+      await tester.pump();
+    }
+    Future<TestGesture> speak(WidgetTester tester, String partial) async {
+      final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
+      await tester.pump(const Duration(milliseconds: 50));
+      await tester.pump(const Duration(milliseconds: 50));
+      connector.connections.last
+        ..serverSends(const VoiceReady())
+        ..serverSends(VoicePartial(0, partial));
+      await tester.pump(const Duration(milliseconds: 50));
+      return gesture;
+    }
+
+    testWidgets('切走再回来，发出去仍算说话输入的', (tester) async {
+      await show(tester, 'a');
+      final gesture = await speak(tester, '明天');
+      await gesture.up();
+      for (var i = 0; i < 4; i++) {
+        await tester.pump(const Duration(milliseconds: 50));
+      }
+      connector.connections.last.serverSends(const VoiceDone('明天开会。', 'stop'));
+      await tester.pump(const Duration(milliseconds: 50));
+      await tester.pump(const Duration(milliseconds: 50));
+
+      await show(tester, 'b');
+      expect(text(tester), '明天开会。');
+      await tester.tap(send);
+      await tester.pump();
+      expect((chat.sent.single.content, chat.sent.single.inputType), ('明天开会。', 2));
+    });
+    testWidgets('正在说话时页面没了：留下说话以前写的，不留半句识别结果', (tester) async {
+      await show(tester, 'a');
+      await tester.enterText(input, '提醒我');
+      final gesture = await speak(tester, '明天下');
+      expect(text(tester), '提醒我明天下');
+      await show(tester, 'b');
+      expect(text(tester), '提醒我');
+      await gesture.cancel();
+      await tester.pump(const Duration(seconds: 1));
+    });
+  });
+}
diff --git a/frontend/test/support/auth_fakes.dart b/frontend/test/support/auth_fakes.dart
index e0e97439..bdefdf35 100644
--- a/frontend/test/support/auth_fakes.dart
+++ b/frontend/test/support/auth_fakes.dart
@@ -26,8 +26,8 @@ class LoggedInAuth extends AuthNotifier {
   Future<void> refreshProfile() async {}
 }
 
-AppUser testAccountUser({bool isTest = false, bool canUse = false, String? nickname}) => AppUser(
-      id: '1',
+AppUser testAccountUser({String id = '1', bool isTest = false, bool canUse = false, String? nickname}) => AppUser(
+      id: id,
       nickname: nickname ?? (isTest ? '测试账户' : '小明'),
       timezone: 'Asia/Shanghai',
       voiceReplyEnabled: true,
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/chat_draft_test.dart`

预期：编译不过，因为要测的东西还没有：`test/chat_draft_test.dart`

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/calendar/calendar_page.dart b/frontend/lib/pages/calendar/calendar_page.dart
index 23648728..9d5ac361 100644
--- a/frontend/lib/pages/calendar/calendar_page.dart
+++ b/frontend/lib/pages/calendar/calendar_page.dart
@@ -271,6 +271,7 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
             InlineChat(
               hintText: l.inlineChatHintCalendar,
               entry: 'calendar_inline',
+              keepsDraft: true,
               maxPanelHeight: constraints.maxHeight * 0.5,
               contextBuilder: () => ChatContext.calendar(ref.read(calendarProvider).selectedDate),
             ),
diff --git a/frontend/lib/pages/chat/chat_page.dart b/frontend/lib/pages/chat/chat_page.dart
index f45b1f0a..66f7069e 100644
--- a/frontend/lib/pages/chat/chat_page.dart
+++ b/frontend/lib/pages/chat/chat_page.dart
@@ -220,6 +220,7 @@ class _ChatPageState extends ConsumerState<ChatPage> {
               child: CopyHintHost(child: ChatMessageList(controller: _scrollController)),
             ),
             ChatComposer(
+              keepsDraft: true,
               onSend: () => WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom()),
             ),
           ],
diff --git a/frontend/lib/pages/chat/widgets/chat_composer.dart b/frontend/lib/pages/chat/widgets/chat_composer.dart
index 4a1da6c3..55318f86 100644
--- a/frontend/lib/pages/chat/widgets/chat_composer.dart
+++ b/frontend/lib/pages/chat/widgets/chat_composer.dart
@@ -8,11 +8,11 @@ import '../../../config/app_config.dart';
 import '../../../l10n/l10n_ext.dart';
 import '../../../models/chat_context.dart';
 import '../../../providers/billing_provider.dart';
+import '../../../providers/chat_draft_provider.dart';
 import '../../../providers/chat_provider.dart';
 import '../../../services/speech_output.dart';
 import '../../../services/voice/audio_capture.dart';
 import '../../../services/voice/voice_connection.dart';
-import '../../../services/voice/voice_draft.dart';
 import '../../../services/voice/voice_input_controller.dart';
 import '../../../services/voice/voice_protocol.dart';
 import '../../../services/voice/voice_tokens.dart';
@@ -41,6 +41,7 @@ class ChatComposer extends ConsumerStatefulWidget {
     this.onSend,
     this.voiceFactory,
     this.entry = 'chat',
+    this.keepsDraft = false,
   });
 
   // 发送那一刻调用，返回用户此刻正在看的日期或任务；聊天页不传
@@ -51,6 +52,8 @@ class ChatComposer extends ConsumerStatefulWidget {
   final VoidCallback? onSend;
   // 这个输入条在哪里，见 ApiService.sendMessage
   final String entry;
+  // 写到一半切走，回来字还在：聊天页和日历页共用一份。别的页面是针对某一条说的，不带
+  final bool keepsDraft;
   // 测试用：换成用假的录音和连接搭出来的语音控制器
   final VoiceInputController Function()? voiceFactory;
 
@@ -59,9 +62,9 @@ class ChatComposer extends ConsumerStatefulWidget {
 }
 
 class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBindingObserver {
-  final _textController = TextEditingController();
+  late ChatDraft _draft = widget.keepsDraft ? ref.read(chatDraftProvider) : ChatDraft();
+  late final _textController = TextEditingController(text: _draft.text);
   final _inputScrollController = ScrollController();
-  final _draft = VoiceDraft();
   final _inputAreaKey = GlobalKey();
   late final VoiceInputController _voice;
   StreamSubscription<VoiceOutcome>? _voiceOutcomes;
@@ -79,7 +82,10 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
         );
     _voice.state.addListener(_onVoiceState);
     _voiceOutcomes = _voice.outcomes.listen(_onVoiceOutcome);
-    _textController.addListener(() => _draft.onTextChanged(_textController.text));
+    _textController.addListener(() {
+      _draft.text = _textController.text;
+      _draft.voice.onTextChanged(_textController.text);
+    });
   }
 
   @override
@@ -104,7 +110,7 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
       );
       return;
     }
-    final inputType = _draft.takeInputType();
+    final inputType = _draft.voice.takeInputType();
     _textController.clear();
     final sending = ref
         .read(chatProvider.notifier)
@@ -118,7 +124,7 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
   void _onVoiceStart() {
     ScaffoldMessenger.of(context).hideCurrentSnackBar();
     unawaited(ref.read(speechOutputProvider).stop());
-    _draft.start(_textController.text);
+    _draft.voice.start(_textController.text);
     unawaited(_voice.begin());
   }
 
@@ -126,7 +132,8 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
     final voice = _voice.state.value;
     if (voice.phase != VoicePhase.idle) {
       _voiceSeconds = voice.seconds;
-      _setInputText(_draft.live(voice.text));
+      _setInputText(_draft.voice.live(voice.text));
+      _draft.text = _draft.voice.restore(); // 还没说完，这时切走和取消一样，不留半句
     }
     if (mounted) setState(() {});
   }
@@ -145,15 +152,15 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
     final l = context.l10n;
     switch (outcome) {
       case VoiceCommitted(:final text, :final hitLimit):
-        _setInputText(_draft.commit(text));
+        _setInputText(_draft.voice.commit(text));
         if (hitLimit) showVoiceMessage(context, _inputAreaKey, l.voiceErrorLimit);
       case VoiceEmpty():
-        _setInputText(_draft.restore());
+        _setInputText(_draft.voice.restore());
         showVoiceMessage(context, _inputAreaKey, l.voiceErrorEmpty);
       case VoiceCancelled():
-        _setInputText(_draft.restore());
+        _setInputText(_draft.voice.restore());
       case VoiceFailed(:final failure):
-        _setInputText(_draft.restore());
+        _setInputText(_draft.voice.restore());
         final msg = switch (failure) {
           VoiceFailure.permission => l.voiceErrorPermission,
           VoiceFailure.busy => l.voiceErrorBusy,
@@ -182,6 +189,13 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
 
   @override
   Widget build(BuildContext context) {
+    // 正开着时换了账户：换成新的那份（空的）
+    if (widget.keepsDraft) {
+      ref.listen<ChatDraft>(chatDraftProvider, (_, next) {
+        _draft = next;
+        _textController.text = next.text;
+      });
+    }
     final c = context.colors;
     final l = context.l10n;
     final voice = _voice.state.value;
diff --git a/frontend/lib/pages/chat/widgets/inline_chat.dart b/frontend/lib/pages/chat/widgets/inline_chat.dart
index 12ab50d1..ee20e77b 100644
--- a/frontend/lib/pages/chat/widgets/inline_chat.dart
+++ b/frontend/lib/pages/chat/widgets/inline_chat.dart
@@ -21,6 +21,7 @@ class InlineChat extends ConsumerStatefulWidget {
     required this.contextBuilder,
     required this.maxPanelHeight,
     required this.entry,
+    this.keepsDraft = false,
   });
 
   // 输入框的占位文字，说明这个聊天框是针对哪一天、哪条任务的
@@ -31,6 +32,8 @@ class InlineChat extends ConsumerStatefulWidget {
   final double maxPanelHeight;
   // 哪个页面的聊天框：calendar_inline、task_inline
   final String entry;
+  // 见 ChatComposer.keepsDraft
+  final bool keepsDraft;
 
   @override
   ConsumerState<InlineChat> createState() => _InlineChatState();
@@ -121,6 +124,7 @@ class _InlineChatState extends ConsumerState<InlineChat> {
             hintText: widget.hintText,
             contextBuilder: widget.contextBuilder,
             entry: widget.entry,
+            keepsDraft: widget.keepsDraft,
             onSend: () => _setExpanded(true),
           ),
         ],
diff --git a/frontend/lib/providers/chat_draft_provider.dart b/frontend/lib/providers/chat_draft_provider.dart
new file mode 100644
index 00000000..573aaa8e
--- /dev/null
+++ b/frontend/lib/providers/chat_draft_provider.dart
@@ -0,0 +1,15 @@
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import '../services/voice/voice_draft.dart';
+import 'auth_provider.dart';
+
+/// 输入框里还没发出去的字，和它是不是说话说出来的
+class ChatDraft {
+  String text = '';
+  final voice = VoiceDraft();
+}
+
+/// 聊天页和日历页共用的那份。切标签时页面会销毁，放在这里才留得住；关掉 App 就没了
+final chatDraftProvider = Provider<ChatDraft>((ref) {
+  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就清掉
+  return ChatDraft();
+});
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1549 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "写到一半切走，字还在，聊天页和日历页同一份"
```

### Task 4：点数用完马上显示（tasks.md 1.4）

**文件：**
- 新建：`frontend/test/billing_provider_test.dart`
- 新建：`frontend/test/chat_quota_after_reply_test.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`
- 修改：`frontend/lib/pages/chat/widgets/chat_composer.dart`
- 修改：`frontend/lib/pages/chat/widgets/inline_chat.dart`
- 修改：`frontend/lib/pages/plugins/plugin_ask_page.dart`
- 修改：`frontend/lib/providers/billing_provider.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`

**接口：**
- 用到：任务 2 的 `errorCode`。
- 产出：`ChatNotifier.onReplyEnded({required bool outOfCredits})`；`BillingNotifier.markEmpty()`；`outOfCreditsOf(ref)` 换掉原来的 `chatInputDisabledOf`、`showsCreditsBannerOf`。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/billing_provider_test.dart b/frontend/test/billing_provider_test.dart
new file mode 100644
index 00000000..92030703
--- /dev/null
+++ b/frontend/test/billing_provider_test.dart
@@ -0,0 +1,59 @@
+import 'dart:async';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/credit_balance.dart';
+import 'package:mysecretary/providers/billing_provider.dart';
+import 'support/billing_fakes.dart';
+
+/// 每次去取都先等着，由测试决定哪一次先回来
+class _SlowApi extends FakeBillingApi {
+  final asked = <Completer<CreditBalance>>[];
+
+  @override
+  Future<CreditBalance> getBalance() {
+    asked.add(Completer());
+    return asked.last.future;
+  }
+}
+
+CreditBalance points(int n) => CreditBalance(balance: n, estimatedReplies: n);
+
+void main() {
+  late _SlowApi api;
+  late BillingNotifier billing;
+  setUp(() {
+    api = _SlowApi();
+    billing = BillingNotifier(api);
+  });
+  int? now() => billing.state?.balance; // ignore: invalid_use_of_protected_member
+
+  test('先去取的晚回来：是旧的，不用', () async {
+    unawaited(billing.load());
+    unawaited(billing.load());
+    api.asked[1].complete(points(0));
+    await pumpEventQueue();
+    api.asked[0].complete(points(1));
+    await pumpEventQueue();
+    expect(now(), 0);
+  });
+  test('服务端说用完了：马上是零；这之前去取的不算，这之后取到的算', () async {
+    unawaited(billing.load());
+    billing.markEmpty();
+    expect(now(), 0);
+    api.asked[0].complete(points(1));
+    await pumpEventQueue();
+    expect(now(), 0);
+    unawaited(billing.load());
+    api.asked[1].complete(points(50));
+    await pumpEventQueue();
+    expect(now(), 50);
+  });
+  test('没取到：保持原样', () async {
+    unawaited(billing.load());
+    api.asked[0].complete(points(3));
+    await pumpEventQueue();
+    unawaited(billing.load());
+    api.asked[1].completeError(Exception('没网'));
+    await pumpEventQueue();
+    expect(now(), 3);
+  });
+}
diff --git a/frontend/test/chat_quota_after_reply_test.dart b/frontend/test/chat_quota_after_reply_test.dart
new file mode 100644
index 00000000..e3186734
--- /dev/null
+++ b/frontend/test/chat_quota_after_reply_test.dart
@@ -0,0 +1,138 @@
+import 'dart:async';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter/services.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/main.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/billing_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/auth_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+
+const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
+const _banner = '点数不足，点击充值继续使用';
+
+/// 回复按真的流给；别的照 FakeHttp
+class _Server extends FakeHttp {
+  int balance = 1;
+  int quotaStatus = 200;
+  String reply = 'data: {"type":"text","content":"在的"}\n\ndata: {"type":"done"}\n\n';
+  int replyStatus = 200;
+  void Function() afterReply = () {};
+
+  @override
+  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
+    if (options.method == 'POST' && options.path == '/chat/messages') {
+      requests.add(options);
+      afterReply();
+      return ResponseBody.fromString(reply, replyStatus, headers: {Headers.contentTypeHeader: ['text/event-stream']});
+    }
+    return super.fetch(options, requestStream, cancelFuture);
+  }
+}
+
+void main() {
+  late _Server server;
+  setUp(() {
+    SharedPreferences.setMockInitialValues({'copy_hint_done': true});
+    FlutterSecureStorage.setMockInitialValues({});
+    server = _Server();
+    server
+      ..statusOf = ((o) => o.path == '/billing/quota' ? server.quotaStatus : 200)
+      ..bodyOf = (o) => switch (o.path) {
+            '/plugins' || '/plugins/daily-cards' || '/chat/messages' => <Object>[],
+            '/billing/quota' => {'balance': server.balance, 'estimatedReplies': server.balance},
+            _ => {'tasks': [], 'marks': <String, int>{}, 'success': true},
+          };
+    ApiService().init(httpClientAdapter: server);
+    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
+  });
+  tearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null));
+
+  Future<void> run(WidgetTester tester) async {
+    for (var i = 0; i < 12; i++) {
+      await tester.pump(const Duration(milliseconds: 50));
+    }
+  }
+  Future<ProviderContainer> open(WidgetTester tester) async {
+    await tester.pumpWidget(ProviderScope(
+      overrides: [authProvider.overrideWith((_) => LoggedInAuth()), testLanguageOverride],
+      child: const MySecretaryApp(),
+    ));
+    await run(tester);
+    final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
+    unawaited(container.read(billingProvider.notifier).load());
+    await run(tester);
+    return container;
+  }
+  final input = find.byKey(const Key('chat-input'));
+  TextField field(WidgetTester tester) => tester.widget<TextField>(input);
+  Future<void> say(WidgetTester tester) async {
+    await tester.enterText(input, '在吗');
+    await tester.tap(find.byKey(const Key('chat-send')));
+    await run(tester);
+  }
+
+  testWidgets('Scenario 答完这句正好用完：回复显示完整，横幅马上出现，输入框停用', (tester) async {
+    await open(tester);
+    expect([find.text(_banner).evaluate().length, field(tester).enabled], [0, true]);
+    server.afterReply = () => server.balance = 0;
+    await say(tester);
+    expect(find.text('在的'), findsOneWidget);
+    expect(find.text(_banner), findsOneWidget);
+    expect([field(tester).enabled, field(tester).decoration!.hintText], [false, '点数不足，请先充值']);
+  });
+  testWidgets('退过款、余额是负的：一样停用', (tester) async {
+    server.balance = -20;
+    await open(tester);
+    expect(find.text(_banner), findsOneWidget);
+    expect(field(tester).enabled, isFalse);
+  });
+  testWidgets('还有点数的：照常能说', (tester) async {
+    await open(tester);
+    await say(tester);
+    expect(find.text(_banner), findsNothing);
+    expect(field(tester).enabled, isTrue);
+  });
+  testWidgets('回复出错也重取一次', (tester) async {
+    await open(tester);
+    server
+      ..reply = 'data: {"type":"error","message":"出错了"}\n\n'
+      ..afterReply = () => server.balance = 0;
+    await say(tester);
+    expect(field(tester).enabled, isFalse);
+  });
+  testWidgets('余额取不到：保持原样', (tester) async {
+    await open(tester);
+    server
+      ..quotaStatus = 503
+      ..afterReply = () => server.balance = 0;
+    await say(tester);
+    expect(find.text(_banner), findsNothing);
+    expect(field(tester).enabled, isTrue);
+  });
+  testWidgets('服务端说点数不足，余额又没取到：横幅也要有；后来充上了，横幅就收起来', (tester) async {
+    final container = await open(tester);
+    server
+      ..quotaStatus = 503
+      ..replyStatus = 402
+      ..reply = '{"message":"点数不足"}';
+    await say(tester);
+    expect(find.text(_banner), findsOneWidget);
+    expect(field(tester).enabled, isFalse);
+    expect(find.text('点数不足'), findsNothing); // 不再另写一行原因
+
+    server
+      ..quotaStatus = 200
+      ..balance = 50;
+    unawaited(container.read(billingProvider.notifier).load()); // 充值页充完会重取
+    await run(tester);
+    expect(find.text(_banner), findsNothing);
+    expect(field(tester).enabled, isTrue);
+  });
+}
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/billing_provider_test.dart test/chat_quota_after_reply_test.dart`

预期：编译不过，因为要测的东西还没有：`test/billing_provider_test.dart`；
4 条失败，都因为还没有这个功能：

- chat_quota_after_reply_test.dart：Scenario 答完这句正好用完：回复显示完整，横幅马上出现，输入框停用
- chat_quota_after_reply_test.dart：退过款、余额是负的：一样停用
- chat_quota_after_reply_test.dart：回复出错也重取一次
- chat_quota_after_reply_test.dart：服务端说点数不足，余额又没取到：横幅也要有；后来充上了，横幅就收起来

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/chat/chat_page.dart b/frontend/lib/pages/chat/chat_page.dart
index 66f7069e..b92e7208 100644
--- a/frontend/lib/pages/chat/chat_page.dart
+++ b/frontend/lib/pages/chat/chat_page.dart
@@ -212,7 +212,7 @@ class _ChatPageState extends ConsumerState<ChatPage> {
         ),
         body: Column(
           children: [
-            if (showsCreditsBannerOf(ref))
+            if (outOfCreditsOf(ref))
               InsufficientCreditsBanner(
                 onTap: () => openBilling(context, from: 'banner'),
               ),
diff --git a/frontend/lib/pages/chat/widgets/chat_composer.dart b/frontend/lib/pages/chat/widgets/chat_composer.dart
index 55318f86..b5975114 100644
--- a/frontend/lib/pages/chat/widgets/chat_composer.dart
+++ b/frontend/lib/pages/chat/widgets/chat_composer.dart
@@ -21,16 +21,12 @@ import 'voice_message.dart';
 import 'voice_mic_button.dart';
 import 'voice_status_line.dart';
 
-// 点数余额已知为 0 才禁用输入（null 表示还在加载，允许发送）
-bool chatInputDisabledOf(WidgetRef ref) {
+// 已知点数用完了才停用输入框、出横幅（null 表示还没取到，允许发送）。退过款的余额可能是负的
+bool outOfCreditsOf(WidgetRef ref) {
   final billing = ref.watch(billingProvider);
-  return billing != null && billing.balance == 0;
+  return billing != null && billing.balance <= 0;
 }
 
-// 余额不足横幅：余额为 0，或者刚收到服务端的「点数不足」
-bool showsCreditsBannerOf(WidgetRef ref) =>
-    chatInputDisabledOf(ref) || ref.watch(chatProvider.select((s) => s.errorCode)) == 'insufficient_credits';
-
 // 底部输入条：麦克风键（按住说话）、文字框、发送键。聊天页和日历页、详情页的聊天框共用同一个，
 // 所以语音输入、字数限制、余额不足时的禁用都和聊天页完全一致
 class ChatComposer extends ConsumerStatefulWidget {
@@ -201,7 +197,7 @@ class _ChatComposerState extends ConsumerState<ChatComposer> with WidgetsBinding
     final voice = _voice.state.value;
     final recording = voice.phase != VoicePhase.idle;
     final isStreaming = ref.watch(chatProvider.select((s) => s.isStreaming));
-    final isInputDisabled = chatInputDisabledOf(ref);
+    final isInputDisabled = outOfCreditsOf(ref);
     final pillBorder = OutlineInputBorder(
       borderRadius: AppRadius.full,
       borderSide: BorderSide(color: c.border),
diff --git a/frontend/lib/pages/chat/widgets/inline_chat.dart b/frontend/lib/pages/chat/widgets/inline_chat.dart
index ee20e77b..bbcb47d3 100644
--- a/frontend/lib/pages/chat/widgets/inline_chat.dart
+++ b/frontend/lib/pages/chat/widgets/inline_chat.dart
@@ -74,7 +74,7 @@ class _InlineChatState extends ConsumerState<InlineChat> {
       child: Column(
         mainAxisSize: MainAxisSize.min,
         children: [
-          if (showsCreditsBannerOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
+          if (outOfCreditsOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
           AnimatedContainer(
             key: const Key('inline-chat-panel'),
             duration: const Duration(milliseconds: 200),
diff --git a/frontend/lib/pages/plugins/plugin_ask_page.dart b/frontend/lib/pages/plugins/plugin_ask_page.dart
index 74c0710d..2990cfcd 100644
--- a/frontend/lib/pages/plugins/plugin_ask_page.dart
+++ b/frontend/lib/pages/plugins/plugin_ask_page.dart
@@ -92,7 +92,7 @@ class _PluginAskPageState extends ConsumerState<PluginAskPage> {
                           padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                           child: Text(l.pluginAskGone, style: AppText.caption.copyWith(color: c.textSecondary)),
                         ),
-                      if (showsCreditsBannerOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
+                      if (outOfCreditsOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
                       Expanded(child: ChatMessageList(controller: _scrollController, question: question)),
                       SafeArea(
                         top: false,
diff --git a/frontend/lib/providers/billing_provider.dart b/frontend/lib/providers/billing_provider.dart
index cd4c84e1..43587139 100644
--- a/frontend/lib/providers/billing_provider.dart
+++ b/frontend/lib/providers/billing_provider.dart
@@ -19,16 +19,28 @@ final paymentSupportedProvider = Provider<bool>((ref) => Platform.isAndroid);
 
 class BillingNotifier extends StateNotifier<CreditBalance?> {
   final BillingApi _api;
+  int _asked = 0; // 第几次去取
+  int _got = 0; // 用上的是第几次的
 
   BillingNotifier(this._api) : super(null);
 
+  /// 取不到就保持原样
   Future<void> load() async {
+    final turn = ++_asked;
     try {
       final q = await _api.getBalance();
+      if (_got > turn) return; // 后发的已经取到了，先发的晚到，是旧的
+      _got = turn;
       state = q;
     } catch (_) {}
   }
 
+  /// 服务端刚说点数不足：余额就是零，不用等取到
+  void markEmpty() {
+    _got = ++_asked; // 在这之前去取的都算旧的
+    state = CreditBalance(balance: 0, estimatedReplies: 0);
+  }
+
   Future<void> refresh() => load();
 }
 
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index 812ac17c..d682b945 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -8,6 +8,7 @@ import '../models/plugin_page.dart';
 import '../services/api_error.dart';
 import '../services/api_service.dart';
 import 'auth_provider.dart';
+import 'billing_provider.dart';
 import 'calendar_provider.dart';
 import 'chat_merge.dart';
 
@@ -79,12 +80,14 @@ class ChatState {
 }
 
 class ChatNotifier extends StateNotifier<ChatState> {
-  ChatNotifier({this.onMessageDone, this.onTestAccountReset, ChatSendStream? sendStream})
+  ChatNotifier({this.onMessageDone, this.onReplyEnded, this.onTestAccountReset, ChatSendStream? sendStream})
       : _sendStream = sendStream ?? ApiService().sendMessage,
         super(const ChatState());
 
   final _api = ApiService();
   final Future<void> Function()? onMessageDone;
+  // 每次回复结束，出错的也算：点数可能刚好用完
+  final void Function({required bool outOfCredits})? onReplyEnded;
   // 测试账户在聊天里说「清理数据」、reset_test_account 成功之后，让点数、日历、插件重新加载
   final Future<void> Function()? onTestAccountReset;
   final ChatSendStream _sendStream;
@@ -223,6 +226,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
       clearStatus: true,
       completedReplies: state.completedReplies + 1,
     );
+    onReplyEnded?.call(outOfCredits: errorCode == 'insufficient_credits');
     if (finished || reset) {
       await _reload();
       try {
@@ -263,6 +267,11 @@ final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
     onMessageDone: () async {
       await ref.read(calendarProvider.notifier).syncToday();
     },
+    onReplyEnded: ({required outOfCredits}) {
+      final billing = ref.read(billingProvider.notifier);
+      if (outOfCredits) billing.markEmpty();
+      billing.load(); // ignore: discarded_futures
+    },
     onTestAccountReset: () => ref.read(authProvider.notifier).afterTestDataReset(),
   );
 });
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1558 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "点数用完当场出横幅、停用输入框"
```

### Task 5：日历分清在取、没取到、真的没有（tasks.md 2.1）

**文件：**
- 新建：`frontend/test/calendar_load_state_test.dart`
- 新建：`frontend/test/calendar_page_state_test.dart`
- 修改：`frontend/lib/pages/calendar/calendar_page.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`
- 修改：`frontend/lib/providers/calendar_provider.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`
- 修改：`frontend/test/calendar_delete_test.dart`
- 修改：`frontend/test/calendar_task_completion_test.dart`
- 修改：`frontend/test/reminder_triggers_test.dart`

**接口：**
- 产出：`CalendarState.selectedDateLoaded`、`error`（选中那天为什么没取到）；`CalendarNotifier.init({marksMonth})`、`retry({marksMonth})`、`loadDateTasks(date, {quiet})`、`refreshSelectedDay({marksMonth})`、`syncFromChat()`、`syncTodayIfNeeded()`。去掉了 `CalendarState.isLoading`。
- 晚到的旧结果不用（`_outdated`），正在勾选、删除的照着再改一遍（`_edits`）。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/calendar_delete_test.dart b/frontend/test/calendar_delete_test.dart
index 124e1fcc..66e30619 100644
--- a/frontend/test/calendar_delete_test.dart
+++ b/frontend/test/calendar_delete_test.dart
@@ -161,6 +161,42 @@ void main() {
     expect(ids(n), ['a', 'b', 'c']);
   });
 
+  test('删除之前就去取的，删了以后才回来：不会又冒出来，圆点再取一次', () async {
+    final slowDay = Completer<List<Task>>();
+    final slowMarks = Completer<Map<String, int>>();
+    final before = [makeTask(id: 'a', periodStart: dayKey), makeTask(id: 'c', periodStart: dayKey)];
+    var marksCalls = 0;
+    final n = CalendarNotifier(
+      fetchUpcoming: () async => [],
+      syncCalendar: (_) async => false,
+      scheduleReminders: (_) async {},
+      deleteRequest: (_) async {},
+      fetchDayTasks: (_) => slowDay.future,
+      fetchMarks: (_) => marksCalls++ == 0 ? slowMarks.future : Future.value({dayKey: 1}),
+    );
+    unawaited(n.selectDate(day));
+    unawaited(n.loadMonthMarks());
+    await n.deleteTask('a');
+    slowDay.complete(before);
+    slowMarks.complete({dayKey: 2});
+    await pumpEventQueue();
+    expect(ids(n), ['c']);
+    expect([n.state.calendarMarks[dayKey], marksCalls], [1, 2]);
+  });
+
+  test('删除还在路上时取回来的：不会又冒出来；没删成的，回到列表里，也只有一份', () async {
+    final gate = Completer<void>();
+    final n = await build(deleteRequest: (_) => gate.future);
+    final pending = expectLater(n.deleteTask('a'), throwsA(isA<DioException>()));
+    await n.loadDateTasks(day);
+    expect(ids(n), ['b', 'c']);
+    gate.completeError(apiError(500, {}));
+    await pending;
+    expect(ids(n), ['a', 'b', 'c']);
+    await n.loadDateTasks(day);
+    expect(ids(n), ['a', 'b', 'c']);
+  });
+
   test('同步失败（比如没有日历权限）：任务仍然是已删除，不抛错', () async {
     final n = await build(syncCalendar: (_) async => throw Exception('PERMISSION_DENIED'));
 
diff --git a/frontend/test/calendar_load_state_test.dart b/frontend/test/calendar_load_state_test.dart
new file mode 100644
index 00000000..99cca622
--- /dev/null
+++ b/frontend/test/calendar_load_state_test.dart
@@ -0,0 +1,267 @@
+import 'dart:async';
+import 'package:dio/dio.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/task.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/calendar_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'support/auth_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/task_fixtures.dart';
+
+const _offline = '网络连接失败，请检查网络后重试';
+
+DioException noNetwork() => DioException.connectionError(requestOptions: RequestOptions(path: '/tasks'), reason: 'offline');
+
+String key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  final now = DateTime.now();
+  final today = DateTime(now.year, now.month, now.day);
+  final tomorrow = DateTime(now.year, now.month, now.day + 1);
+
+  late Map<String, List<Task>> server; // 每天的任务
+  late Map<String, int> marks;
+  late bool dayDown, marksDown, upcomingDown;
+  late int synced;
+
+  setUp(() {
+    server = {
+      key(today): [makeTask(id: 'a', periodStart: key(today))],
+      key(tomorrow): [makeTask(id: 'b', periodStart: key(tomorrow))],
+    };
+    marks = {key(today): 1};
+    dayDown = marksDown = upcomingDown = false;
+    synced = 0;
+  });
+
+  CalendarNotifier build({Future<List<Task>> Function(String date)? fetchDayTasks}) => CalendarNotifier(
+        fetchUpcoming: () async {
+          if (upcomingDown) throw noNetwork();
+          return [for (final list in server.values) ...list.where((t) => !t.isCancelled)];
+        },
+        syncCalendar: (_) async {
+          synced++;
+          return true;
+        },
+        scheduleReminders: (_) async {},
+        reportAck: (_, __, ___) async {},
+        fetchDayTasks: fetchDayTasks ?? (date) async => dayDown ? throw noNetwork() : [...?server[date]],
+        fetchMarks: (_) async => marksDown ? throw noNetwork() : marks,
+      );
+
+  List<String> ids(CalendarNotifier n) => [for (final t in n.state.selectedDateTasks) t.id];
+
+  test('还没取回来：不算取到，也没有原因；取到了、这天真的没有：算取到', () async {
+    final gate = Completer<List<Task>>();
+    final n = build(fetchDayTasks: (_) => gate.future);
+    unawaited(n.selectDate(today));
+    expect([n.state.selectedDateLoaded, n.state.error], [false, null]);
+    gate.complete([]);
+    await pumpEventQueue();
+    expect([n.state.selectedDateLoaded, n.state.error, ids(n)], [true, null, []]);
+  });
+
+  test('没取到：写原因，不算取到；重试时先收起原因，取到以后任务和圆点都有', () async {
+    dayDown = marksDown = upcomingDown = true;
+    final n = build();
+    await n.init();
+    expect([n.state.selectedDateLoaded, n.state.error, n.state.calendarMarks], [false, _offline, {}]);
+
+    dayDown = marksDown = false;
+    final again = n.retry();
+    expect([n.state.selectedDateLoaded, n.state.error], [false, null]);
+    await again;
+    expect([ids(n), n.state.error, n.state.calendarMarks], [['a'], null, marks]);
+  });
+
+  test('重试时取的是月历正显示的那个月的圆点', () async {
+    final asked = <String>[];
+    final n = CalendarNotifier(fetchDayTasks: (_) async => [], fetchMarks: (month) async {
+      asked.add(month);
+      return {};
+    });
+    await n.retry(marksMonth: DateTime(2027, 3, 1));
+    expect(asked, ['2027-03']);
+  });
+
+  test('任务、圆点、同步各取各的：一个失败，另外两个照做', () async {
+    marksDown = true;
+    final noMarks = build();
+    await noMarks.init();
+    expect([ids(noMarks), noMarks.state.error, synced], [['a'], null, 1]);
+
+    marksDown = false;
+    dayDown = true;
+    final noTasks = build();
+    await noTasks.init();
+    expect([noTasks.state.error, noTasks.state.calendarMarks, synced], [_offline, marks, 2]);
+
+    dayDown = false;
+    upcomingDown = true;
+    final noSync = build();
+    await noSync.init();
+    expect([ids(noSync), noSync.state.error, noSync.state.calendarMarks, synced], [['a'], null, marks, 2]);
+  });
+
+  test('翻月时圆点没取到：不抛错，原来的圆点还在', () async {
+    final n = build();
+    await n.loadMonthMarks();
+    marksDown = true;
+    await n.loadMonthMarks();
+    expect(n.state.calendarMarks, marks);
+  });
+
+  test('Scenario 点另一天时断了网：明天写原因，点回今天任务还在', () async {
+    final n = build();
+    await n.selectDate(today);
+    dayDown = true;
+    await n.selectDate(tomorrow);
+    expect([ids(n), n.state.selectedDateLoaded, n.state.error], [[], false, _offline]);
+
+    final back = n.selectDate(today);
+    expect([ids(n), n.state.error], [['a'], null]); // 点回来的一刻，明天的原因已经收起
+    await back;
+    expect([ids(n), n.state.error], [['a'], _offline]);
+  });
+
+  test('先点的明天很慢、最后没取到，人已经回到今天：今天不写明天的原因；取到了的记在明天名下', () async {
+    final slow = [Completer<List<Task>>(), Completer<List<Task>>(), Completer<List<Task>>()];
+    var tries = 0;
+    final n = build(fetchDayTasks: (date) => date == key(tomorrow) ? slow[tries++].future : Future.value(server[date]));
+    unawaited(n.selectDate(tomorrow));
+    await n.selectDate(today);
+    slow[0].completeError(noNetwork());
+    await pumpEventQueue();
+    expect([ids(n), n.state.error], [['a'], null]);
+
+    unawaited(n.selectDate(tomorrow));
+    await n.selectDate(today);
+    slow[1].complete(server[key(tomorrow)]);
+    await pumpEventQueue();
+    expect(ids(n), ['a']);
+    unawaited(n.selectDate(tomorrow)); // 这一次还没回来，先看到上次取到的
+    expect(ids(n), ['b']);
+  });
+
+  test('自动重取没取到：有旧内容的不提示；取到了，写着的原因收起来', () async {
+    final n = build();
+    await n.selectDate(today);
+    dayDown = true;
+    await n.refreshSelectedDay();
+    expect([ids(n), n.state.error], [['a'], null]);
+
+    await n.selectDate(today);
+    expect(n.state.error, _offline);
+    await n.refreshSelectedDay();
+    expect(n.state.error, _offline); // 还是没取到：原来写着的留着
+    dayDown = false;
+    server[key(today)] = [];
+    await n.refreshSelectedDay();
+    expect([ids(n), n.state.error, n.state.selectedDateLoaded], [[], null, true]);
+  });
+
+  test('自动重取没取到，而这天从来没取到过：写原因，不能一直转圈', () async {
+    dayDown = true;
+    final n = build();
+    await n.refreshSelectedDay();
+    expect([n.state.selectedDateLoaded, n.state.error], [false, _offline]);
+  });
+
+  test('同一天先后取了两次，先取的晚到：是旧的，不用；圆点、今后 30 天也一样', () async {
+    final days = [Completer<List<Task>>(), Completer<List<Task>>()];
+    final months = [Completer<Map<String, int>>(), Completer<Map<String, int>>()];
+    final coming = [Completer<List<Task>>(), Completer<List<Task>>()];
+    var d = 0, m = 0, c = 0;
+    final written = <String>[];
+    final n = CalendarNotifier(
+      fetchDayTasks: (_) => days[d++].future,
+      fetchMarks: (_) => months[m++].future,
+      fetchUpcoming: () => coming[c++].future,
+      syncCalendar: (tasks) async {
+        written.addAll(tasks.map((t) => t.id));
+        return true;
+      },
+      scheduleReminders: (tasks) async => written.addAll(tasks.map((t) => '提醒 ${t.id}')),
+      reportAck: (_, __, ___) async {},
+    );
+    for (var i = 0; i < 2; i++) {
+      unawaited(n.loadDateTasks(today));
+      unawaited(n.loadMonthMarks());
+      unawaited(n.syncTodayIfNeeded());
+    }
+    for (final i in [1, 0]) {
+      days[i].complete([makeTask(id: '第 $i 次')]);
+      months[i].complete({key(today): i});
+      coming[i].complete([makeTask(id: '第 $i 次')]);
+      await pumpEventQueue();
+    }
+    expect([ids(n), n.state.calendarMarks, written], [['第 1 次'], {key(today): 1}, ['提醒 第 1 次', '第 1 次']]);
+  });
+
+  test('先取的没取到、晚到：后取的已经有了，不写原因', () async {
+    final days = [Completer<List<Task>>(), Completer<List<Task>>()];
+    var d = 0;
+    final n = build(fetchDayTasks: (_) => days[d++].future);
+    unawaited(n.loadDateTasks(today));
+    unawaited(n.loadDateTasks(today));
+    days[1].complete([]);
+    await pumpEventQueue();
+    days[0].completeError(noNetwork());
+    await pumpEventQueue();
+    expect([n.state.error, n.state.selectedDateLoaded], [null, true]);
+  });
+
+  test('聊天页打开、回复结束：同步的时候把今天的也取好，已取消的也在；没取到不抛错', () async {
+    server[key(today)]!.add(makeTask(id: '取消的', periodStart: key(today), status: 3));
+    final n = build();
+    await n.syncFromChat();
+    expect([ids(n), synced], [['a', '取消的'], 1]);
+    dayDown = upcomingDown = true;
+    await n.syncFromChat();
+    expect([ids(n), n.state.error], [['a', '取消的'], null]);
+  });
+
+  test('换了人：上一个人的任务不留着', () async {
+    FlutterSecureStorage.setMockInitialValues({});
+    ApiService().init(httpClientAdapter: FakeHttp()
+      ..body = {
+        'tasks': [taskToJson(makeTask(id: 'a', periodStart: key(today)))],
+        'marks': <String, int>{},
+      });
+    final auth = LoggedInAuth();
+    final container = ProviderContainer(overrides: [authProvider.overrideWith((_) => auth)]);
+    addTearDown(container.dispose);
+    await container.read(calendarProvider.notifier).selectDate(today);
+    expect(container.read(calendarProvider).selectedDateTasks, hasLength(1));
+    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
+    auth.state = AuthState(user: testAccountUser(id: '2'));
+    expect(container.read(calendarProvider).tasksByDate, isEmpty);
+  });
+
+  test('取的途中换了人：晚到的不写进去，也不报错', () async {
+    final gate = Completer<List<Task>>();
+    final n = CalendarNotifier(
+      fetchDayTasks: (_) => gate.future,
+      fetchMarks: (_) async {
+        await gate.future;
+        return {};
+      },
+      fetchUpcoming: () => gate.future,
+      syncCalendar: (_) async {
+        synced++;
+        return true;
+      },
+      scheduleReminders: (_) async => synced++,
+      reportAck: (_, __, ___) async {},
+    );
+    final all = Future.wait([n.selectDate(today), n.loadMonthMarks(), n.syncToday(), n.refreshReminders()]);
+    n.dispose();
+    gate.complete([]);
+    await all;
+    expect(synced, 0); // 系统日历和提醒也不动
+  });
+}
diff --git a/frontend/test/calendar_page_state_test.dart b/frontend/test/calendar_page_state_test.dart
new file mode 100644
index 00000000..14cdcf85
--- /dev/null
+++ b/frontend/test/calendar_page_state_test.dart
@@ -0,0 +1,188 @@
+import 'dart:async';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/task.dart';
+import 'package:mysecretary/pages/calendar/calendar_page.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/calendar_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/theme/app_theme.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'package:table_calendar/table_calendar.dart';
+import 'support/auth_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/task_fixtures.dart';
+
+const _offline = '网络连接失败，请检查网络后重试';
+
+String key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
+
+void main() {
+  final now = DateTime.now();
+  final today = DateTime(now.year, now.month, now.day);
+
+  late List<Task> tasks;
+  late bool down;
+  late Completer<void>? gate; // 不为空时，取任务的先等着
+  late List<String> marksAsked;
+  late LoggedInAuth auth;
+  late ProviderContainer container;
+
+  setUp(() {
+    SharedPreferences.setMockInitialValues({});
+    FlutterSecureStorage.setMockInitialValues({});
+    ApiService().init(httpClientAdapter: FakeHttp());
+    tasks = [makeTask(id: 'a', title: '开会', periodStart: key(today))];
+    down = false;
+    gate = null;
+    marksAsked = [];
+    auth = LoggedInAuth();
+  });
+
+  Never noNetwork() => throw DioException.connectionError(requestOptions: RequestOptions(path: '/tasks'), reason: 'offline');
+
+  Future<void> run(WidgetTester tester) async {
+    for (var i = 0; i < 6; i++) {
+      await tester.pump(const Duration(milliseconds: 50));
+    }
+  }
+
+  Future<void> open(WidgetTester tester, {Size size = const Size(402, 1100)}) async {
+    tester.view.physicalSize = size;
+    tester.view.devicePixelRatio = 1.0;
+    addTearDown(tester.view.reset);
+    await tester.pumpWidget(ProviderScope(
+      overrides: [
+        authProvider.overrideWith((_) => auth),
+        calendarProvider.overrideWith((ref) => CalendarNotifier(
+              fetchUpcoming: () async => down ? noNetwork() : tasks,
+              syncCalendar: (_) async => false,
+              scheduleReminders: (_) async {},
+              reportAck: (_, __, ___) async {},
+              fetchDayTasks: (_) async {
+                await gate?.future;
+                return down ? noNetwork() : [...tasks];
+              },
+              fetchMarks: (month) async {
+                marksAsked.add(month);
+                return down ? noNetwork() : {if (tasks.isNotEmpty) key(today): tasks.length};
+              },
+            )),
+      ],
+      child: testMaterialApp(theme: AppTheme.light, home: const CalendarPage()),
+    ));
+    await run(tester);
+    container = ProviderScope.containerOf(tester.element(find.byType(CalendarPage)));
+  }
+
+  int dots(WidgetTester tester) =>
+      tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).eventLoader!(today).length;
+
+  testWidgets('还在取：转圈，不说「暂无安排」', (tester) async {
+    gate = Completer();
+    await open(tester);
+    expect(find.byType(CircularProgressIndicator), findsOneWidget);
+    expect(find.text('暂无安排'), findsNothing);
+    gate!.complete();
+    await run(tester);
+    expect(find.byType(CircularProgressIndicator), findsNothing);
+    expect(find.text('开会'), findsOneWidget);
+  });
+
+  testWidgets('Scenario 没网时打开日历；连上以后重试：任务和圆点都出来，原因收起来', (tester) async {
+    down = true;
+    await open(tester);
+    expect(find.text(_offline), findsOneWidget);
+    expect(find.text('重试'), findsOneWidget);
+    expect(find.text('暂无安排'), findsNothing);
+    expect(find.byType(CircularProgressIndicator), findsNothing);
+    expect(dots(tester), 0);
+
+    down = false;
+    await tester.tap(find.text('重试'));
+    await run(tester);
+    expect(find.text('开会'), findsOneWidget);
+    expect(dots(tester), 1);
+    expect([find.text(_offline).evaluate().length, find.text('重试').evaluate().length], [0, 0]);
+  });
+
+  testWidgets('Scenario 真的没有安排', (tester) async {
+    tasks = [];
+    await open(tester);
+    expect(find.text('暂无安排'), findsOneWidget);
+    expect(find.text('重试'), findsNothing);
+  });
+
+  testWidgets('以前取到过，再点这天没取到：任务还在，原因和「重试」在列表上面一行', (tester) async {
+    await open(tester);
+    down = true;
+    await container.read(calendarProvider.notifier).selectDate(today);
+    await run(tester);
+    expect(find.text('开会'), findsOneWidget);
+    final reason = tester.getRect(find.text(_offline)), retry = tester.getRect(find.text('重试'));
+    expect(reason.bottom, lessThan(tester.getRect(find.text('开会')).top));
+    expect((reason.center.dy - retry.center.dy).abs(), lessThan(2));
+
+    down = false;
+    await tester.tap(find.text('重试'));
+    await run(tester);
+    expect(find.text(_offline), findsNothing);
+  });
+
+  testWidgets('以前取到过、那时没有安排，再点没取到：写原因，不说「暂无安排」', (tester) async {
+    tasks = [];
+    await open(tester);
+    down = true;
+    await container.read(calendarProvider.notifier).selectDate(today);
+    await run(tester);
+    expect(find.text(_offline), findsOneWidget);
+    expect(find.text('暂无安排'), findsNothing);
+  });
+
+  testWidgets('翻到别的月再点「重试」：取的是正看着的那个月的圆点', (tester) async {
+    down = true;
+    await open(tester);
+    await tester.tap(find.byIcon(Icons.chevron_right_rounded).first);
+    await tester.pumpAndSettle();
+    marksAsked.clear();
+    await tester.tap(find.text('重试'));
+    await run(tester);
+    expect(marksAsked, [key(DateTime(today.year, today.month + 1)).substring(0, 7)]);
+  });
+
+  testWidgets('停在日历页时日历整个重来（换了账户、清空了测试数据）：自己重新取，不会一直转圈', (tester) async {
+    await open(tester);
+    await tester.tap(find.byIcon(Icons.chevron_right_rounded).first);
+    await tester.pumpAndSettle();
+    marksAsked.clear();
+    tasks = [makeTask(id: 'b', title: '别人的事', periodStart: key(today))];
+    container.invalidate(calendarProvider);
+    await run(tester);
+    expect([find.text('开会').evaluate().length, find.text('别人的事').evaluate().length], [0, 1]);
+    expect(marksAsked, [key(today).substring(0, 7)]); // 月历也回到今天
+  });
+
+  testWidgets('停在日历页时登录失效：不再去取', (tester) async {
+    await open(tester);
+    marksAsked.clear();
+    auth.sessionExpired();
+    container.invalidate(calendarProvider);
+    await run(tester);
+    expect(marksAsked, isEmpty);
+  });
+
+  testWidgets('屏幕矮的时候，转圈、原因都不溢出', (tester) async {
+    gate = Completer();
+    down = true;
+    await open(tester, size: const Size(402, 640));
+    expect(tester.takeException(), isNull);
+    gate!.complete();
+    await run(tester);
+    expect(find.text(_offline), findsOneWidget);
+    expect(tester.takeException(), isNull);
+  });
+}
diff --git a/frontend/test/calendar_task_completion_test.dart b/frontend/test/calendar_task_completion_test.dart
index e1c4f512..c776b017 100644
--- a/frontend/test/calendar_task_completion_test.dart
+++ b/frontend/test/calendar_task_completion_test.dart
@@ -159,7 +159,7 @@ void main() {
     expect(n.state.tasksByDate.values.every((list) => list.single.status == 2), isTrue);
   });
 
-  test('在途期间列表被重新加载（服务端还是旧状态）：成功后仍显示目标状态', () async {
+  test('在途期间列表被重新加载（服务端还是旧状态）：勾不弹回去，成功后也还是勾着', () async {
     final gate = Completer<Task>();
     final n = await build(setCompletion: (id, done) {
       calls.add((id, done));
@@ -168,11 +168,41 @@ void main() {
 
     final pending = n.setTaskCompleted('t1', true);
     await n.loadDateTasks(day);
-    expect(statusOf(n, 't1'), 1);
+    expect(statusOf(n, 't1'), 2);
 
     gate.complete(makeTask(id: 't1', status: 2));
     await pending;
 
     expect(statusOf(n, 't1'), 2);
   });
+
+  test('勾选之前就去取的，勾完了才回来：是旧的，勾还在；勾完以后再取的，以服务端为准', () async {
+    final slow = Completer<List<Task>>();
+    var first = true;
+    final n = CalendarNotifier(
+      fetchUpcoming: () async => [],
+      scheduleReminders: (_) async {},
+      setCompletion: (id, _) async => makeTask(id: id, status: 2),
+      fetchDayTasks: (_) {
+        if (!first) return Future.value([makeTask(id: 't1')]); // 又在电脑上取消勾选了
+        first = false;
+        return slow.future;
+      },
+    );
+    unawaited(n.selectDate(day));
+    await n.setTaskCompleted('t1', true);
+    slow.complete([makeTask(id: 't1')]);
+    await pumpEventQueue();
+    expect(statusOf(n, 't1'), 2);
+
+    await n.loadDateTasks(day);
+    expect(statusOf(n, 't1'), 1);
+  });
+
+  test('没勾上的：之后取回来的照服务端的', () async {
+    final n = await build(setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));
+    await expectLater(n.setTaskCompleted('t1', true), throwsA(isA<DioException>()));
+    await n.loadDateTasks(day);
+    expect(statusOf(n, 't1'), 1);
+  });
 }
diff --git a/frontend/test/reminder_triggers_test.dart b/frontend/test/reminder_triggers_test.dart
index 9933a13f..b9a1d60c 100644
--- a/frontend/test/reminder_triggers_test.dart
+++ b/frontend/test/reminder_triggers_test.dart
@@ -18,6 +18,7 @@ void main() {
           scheduled++;
         },
         reportAck: (_, __, ___) async {},
+        fetchDayTasks: (_) async => [],
       );
 
   setUp(() => scheduled = 0);
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/calendar_delete_test.dart test/calendar_load_state_test.dart test/calendar_page_state_test.dart test/calendar_task_completion_test.dart test/reminder_triggers_test.dart`

预期：编译不过，因为要测的东西还没有：`test/calendar_load_state_test.dart`、`test/calendar_delete_test.dart`；
11 条失败，都因为还没有这个功能：

- calendar_delete_test.dart：删除之前就去取的，删了以后才回来：不会又冒出来，圆点再取一次
- calendar_delete_test.dart：删除还在路上时取回来的：不会又冒出来；没删成的，回到列表里，也只有一份
- calendar_task_completion_test.dart：在途期间列表被重新加载（服务端还是旧状态）：勾不弹回去，成功后也还是勾着
- calendar_task_completion_test.dart：勾选之前就去取的，勾完了才回来：是旧的，勾还在；勾完以后再取的，以服务端为准
- calendar_page_state_test.dart：还在取：转圈，不说「暂无安排」
- calendar_page_state_test.dart：Scenario 没网时打开日历；连上以后重试：任务和圆点都出来，原因收起来
- calendar_page_state_test.dart：以前取到过，再点这天没取到：任务还在，原因和「重试」在列表上面一行
- calendar_page_state_test.dart：以前取到过、那时没有安排，再点没取到：写原因，不说「暂无安排」
- calendar_page_state_test.dart：翻到别的月再点「重试」：取的是正看着的那个月的圆点
- calendar_page_state_test.dart：停在日历页时日历整个重来（换了账户、清空了测试数据）：自己重新取，不会一直转圈
- calendar_page_state_test.dart：屏幕矮的时候，转圈、原因都不溢出

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/calendar/calendar_page.dart b/frontend/lib/pages/calendar/calendar_page.dart
index 9d5ac361..e1571ccb 100644
--- a/frontend/lib/pages/calendar/calendar_page.dart
+++ b/frontend/lib/pages/calendar/calendar_page.dart
@@ -5,6 +5,7 @@ import 'package:table_calendar/table_calendar.dart';
 import '../../l10n/date_text.dart';
 import '../../l10n/l10n_ext.dart';
 import '../../models/chat_context.dart';
+import '../../providers/auth_provider.dart';
 import '../../providers/calendar_provider.dart';
 import '../../providers/chat_provider.dart';
 import '../../models/task.dart';
@@ -28,11 +29,41 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
   void initState() {
     super.initState();
     Usage.record(UsageEvent.calendarViewed, {'view': 'month'});
-    WidgetsBinding.instance.addPostFrameCallback((_) {
-      ref.read(calendarProvider.notifier).init();
-    });
+    WidgetsBinding.instance.addPostFrameCallback((_) => _init());
+  }
+
+  void _init() {
+    if (mounted) ref.read(calendarProvider.notifier).init(marksMonth: _focusedDay);
   }
 
+  void _retry() => ref.read(calendarProvider.notifier).retry(marksMonth: _focusedDay);
+
+  // 这天的任务没取到、也没有旧的可看：和任务详情没取到时一样
+  Widget _failed(String reason) => Center(
+        child: Padding(
+          padding: const EdgeInsets.all(24),
+          child: Column(
+            mainAxisSize: MainAxisSize.min,
+            children: [
+              Text(reason, textAlign: TextAlign.center, style: AppText.body.copyWith(color: context.colors.textSecondary)),
+              const SizedBox(height: 16),
+              TextButton(onPressed: _retry, child: Text(context.l10n.commonRetry)),
+            ],
+          ),
+        ),
+      );
+
+  // 旧的还在，只是没取到新的：在列表上面写一行
+  Widget _failedLine(String reason) => Padding(
+        padding: const EdgeInsets.only(left: 16, right: 8, bottom: 4),
+        child: Row(
+          children: [
+            Expanded(child: Text(reason, style: AppText.caption.copyWith(color: context.colors.textSecondary))),
+            TextButton(onPressed: _retry, child: Text(context.l10n.commonRetry)),
+          ],
+        ),
+      );
+
   @override
   Widget build(BuildContext context) {
     final state = ref.watch(calendarProvider);
@@ -45,6 +76,12 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
     ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
       if (next != prev) ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay);
     });
+    // 停在这一页时换了账户、清空了测试数据：日历整个重来，什么都还没取
+    ref.listen(calendarProvider.notifier, (_, __) {
+      if (!ref.read(authProvider).isLoggedIn) return; // 登录失效了，马上去登录页
+      setState(() => _focusedDay = DateTime.now());
+      WidgetsBinding.instance.addPostFrameCallback((_) => _init());
+    });
 
     String headerText;
     if (isSameDay(selected, now)) {
@@ -124,6 +161,8 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
                       ref.read(calendarProvider.notifier).selectDate(selected);
                     },
                     onPageChanged: (focusedDay) {
+                      // 不是用户翻的，是这里换了日子、月历自己翻过来的：圆点已经在取了
+                      if (focusedDay.year == _focusedDay.year && focusedDay.month == _focusedDay.month) return;
                       Usage.record(UsageEvent.calendarViewed, {'view': 'month'});
                       setState(() => _focusedDay = focusedDay);
                       ref.read(calendarProvider.notifier).loadMonthMarks(month: focusedDay);
@@ -221,9 +260,12 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
           ),
 
           // Task list
-          if (state.isLoading)
-            const SliverFillRemaining(child: Center(child: CircularProgressIndicator()))
-          else if (state.selectedDateTasks.isEmpty)
+          if (state.error case final reason? when taskCount > 0) SliverToBoxAdapter(child: _failedLine(reason)),
+          if (state.error case final reason? when taskCount == 0)
+            SliverFillRemaining(hasScrollBody: false, child: _failed(reason))
+          else if (!state.selectedDateLoaded)
+            const SliverFillRemaining(hasScrollBody: false, child: Center(child: CircularProgressIndicator()))
+          else if (taskCount == 0)
             SliverFillRemaining(
               hasScrollBody: false,
               child: Center(
diff --git a/frontend/lib/pages/chat/chat_page.dart b/frontend/lib/pages/chat/chat_page.dart
index b92e7208..a8feaa7c 100644
--- a/frontend/lib/pages/chat/chat_page.dart
+++ b/frontend/lib/pages/chat/chat_page.dart
@@ -59,7 +59,7 @@ class _ChatPageState extends ConsumerState<ChatPage> {
     await chat.loadHistory(refresh: true);
 
     // 触发日历同步
-    ref.read(calendarProvider.notifier).syncTodayIfNeeded();
+    ref.read(calendarProvider.notifier).syncFromChat();
 
     // 三段式时间感知问候
     await _checkAndSendGreeting();
diff --git a/frontend/lib/providers/calendar_provider.dart b/frontend/lib/providers/calendar_provider.dart
index fd4c4765..dab302e7 100644
--- a/frontend/lib/providers/calendar_provider.dart
+++ b/frontend/lib/providers/calendar_provider.dart
@@ -2,44 +2,46 @@ import 'dart:async';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import 'package:flutter/foundation.dart';
 import '../models/task.dart';
+import '../services/api_error.dart';
 import '../services/api_service.dart';
 import '../services/calendar_service.dart';
 import '../services/task_reminder/task_reminder_scheduler.dart';
 import '../services/test_mode.dart';
+import 'auth_provider.dart';
+
+DateTime _dayOf(DateTime d) => DateTime(d.year, d.month, d.day);
 
 class CalendarState {
   final DateTime selectedDate;
-  final Map<DateTime, List<Task>> tasksByDate;
+  final Map<DateTime, List<Task>> tasksByDate; // 取到过的日子才有
   final Map<String, int> calendarMarks;
-  final bool isLoading;
-  final String? error;
+  final String? error; // 选中的那天为什么没取到
 
   const CalendarState({
     required this.selectedDate,
     this.tasksByDate = const {},
     this.calendarMarks = const {},
-    this.isLoading = false,
     this.error,
   });
 
-  List<Task> get selectedDateTasks => tasksByDate[_normalizeDate(selectedDate)] ?? [];
+  List<Task> get selectedDateTasks => tasksByDate[_dayOf(selectedDate)] ?? [];
+
+  /// 选中的那天取到过。没取到过、也没有 error 的，是还在取
+  bool get selectedDateLoaded => tasksByDate.containsKey(_dayOf(selectedDate));
 
   CalendarState copyWith({
     DateTime? selectedDate,
     Map<DateTime, List<Task>>? tasksByDate,
     Map<String, int>? calendarMarks,
-    bool? isLoading,
     String? error,
+    bool clearError = false,
   }) =>
       CalendarState(
         selectedDate: selectedDate ?? this.selectedDate,
         tasksByDate: tasksByDate ?? this.tasksByDate,
         calendarMarks: calendarMarks ?? this.calendarMarks,
-        isLoading: isLoading ?? this.isLoading,
-        error: error,
+        error: clearError ? null : (error ?? this.error),
       );
-
-  static DateTime _normalizeDate(DateTime d) => DateTime(d.year, d.month, d.day);
 }
 
 class CalendarNotifier extends StateNotifier<CalendarState> {
@@ -72,32 +74,72 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
   final Future<void> Function(String taskId) _deleteRequest;
   final Set<String> _completionInFlight = {};
   final Set<String> _deleteInFlight = {};
+  int _asked = 0; // 第几次去取
+  final _got = <String, int>{}; // 某一天、某个月、今后 30 天，用上的各是第几次的
+  int _deletedAt = 0; // 最近一次删除，在第几次去取之后
+  // 这里勾选、删除的（status 为 null 是删掉），doneAt 是办完时去取过几次，还在办的为 null
+  final _edits = <String, ({int? status, int? doneAt})>{};
 
-  Future<void> init() async {
-    await loadMonthMarks();
-    await loadDateTasks(state.selectedDate);
-    await syncTodayIfNeeded();
-  }
+  /// 打开日历页。各取各的，一个没取到不影响另外两个。marksMonth：页面上月历正显示的月份
+  Future<void> init({DateTime? marksMonth}) => Future.wait([retry(marksMonth: marksMonth), syncTodayIfNeeded()]);
 
   Future<void> selectDate(DateTime date) async {
-    state = state.copyWith(selectedDate: date);
+    state = state.copyWith(selectedDate: date, clearError: true);
     await loadDateTasks(date);
   }
 
-  Future<void> loadDateTasks(DateTime date) async {
-    final dateStr = _dateToStr(date);
-    final tasks = await _fetchDayTasks(dateStr);
-    final normalized = DateTime(date.year, date.month, date.day);
-    state = state.copyWith(
-      tasksByDate: {...state.tasksByDate, normalized: tasks},
-      isLoading: false,
-    );
+  /// 点了「重试」
+  Future<void> retry({DateTime? marksMonth}) async {
+    state = state.copyWith(clearError: true);
+    await Future.wait([loadDateTasks(state.selectedDate), loadMonthMarks(month: marksMonth)]);
+  }
+
+  /// 没取到时写原因；quiet 是没人点、自动重取的，页面上有旧内容就不提
+  Future<void> loadDateTasks(DateTime date, {bool quiet = false}) async {
+    final day = _dateToStr(date);
+    final turn = ++_asked;
+    try {
+      final tasks = await _fetchDayTasks(day);
+      if (_outdated(day, turn)) return;
+      _got[day] = turn;
+      state = state.copyWith(
+        tasksByDate: {...state.tasksByDate, _dayOf(date): _withEdits(tasks, turn)},
+        clearError: day == _dateToStr(state.selectedDate),
+      );
+    } catch (e) {
+      debugPrint('取 $day 的任务失败: $e');
+      if (_outdated(day, turn) || day != _dateToStr(state.selectedDate) || (quiet && state.selectedDateLoaded)) return;
+      state = state.copyWith(error: errorMessageOf(e));
+    }
   }
 
+  /// 后去取的已经用上了，或者已经换了人：先去取的这份晚到，不要
+  bool _outdated(String what, int turn) => !mounted || (_got[what] ?? 0) > turn;
+
+  // 在勾选、删除办完之前就去取的，取回来还是旧样子：照着再改一遍，不让勾弹回去、删掉的又出来
+  List<Task> _withEdits(List<Task> tasks, int turn) => [
+        for (final t in tasks)
+          if (_edits[t.id] case final edit? when (edit.doneAt ?? turn) >= turn) ...[
+            if (edit.status != null) t.copyWith(status: edit.status),
+          ] else
+            t,
+      ];
+
+  /// 没取到就保留原来的圆点，不提示：任务照常看得到
   Future<void> loadMonthMarks({DateTime? month}) async {
     final target = month ?? state.selectedDate;
     final monthStr = '${target.year}-${target.month.toString().padLeft(2, '0')}';
-    final marks = await _fetchMarks(monthStr);
+    final turn = ++_asked;
+    final Map<String, int> marks;
+    try {
+      marks = await _fetchMarks(monthStr);
+    } catch (e) {
+      debugPrint('取 $monthStr 的圆点失败: $e');
+      return;
+    }
+    if (_outdated(monthStr, turn)) return;
+    if (_deletedAt > turn) return loadMonthMarks(month: target); // 等的时候删了一条，这份里可能还算着它
+    _got[monthStr] = turn;
     // 服务端不会返回没有任务的日子，所以先清掉这个月的旧值再合并，否则最后一条任务被删的那天圆点不会消失
     final prefix = '$monthStr-';
     final kept = {
@@ -109,25 +151,27 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
 
   // 聊天回复结束后，重取选中日期的列表和这个月的圆点；失败就保留现有内容，不清空也不报错。
   // marksMonth：页面上月历正显示的月份（用户可能翻到了别的月），默认是选中日期所在的月
-  Future<void> refreshSelectedDay({DateTime? marksMonth}) async {
-    final date = state.selectedDate;
+  Future<void> refreshSelectedDay({DateTime? marksMonth}) =>
+      Future.wait([loadDateTasks(state.selectedDate, quiet: true), loadMonthMarks(month: marksMonth)]);
+
+  /// 打开聊天页、每次回复结束：在后台同步，今天的任务也先取好，切到日历马上看得到
+  Future<void> syncFromChat() => Future.wait([syncTodayIfNeeded(), loadDateTasks(DateTime.now(), quiet: true)]);
+
+  /// 在后台同步一次，没成功也不打扰
+  Future<void> syncTodayIfNeeded() async {
     try {
-      final tasks = await _fetchDayTasks(_dateToStr(date));
-      final normalized = DateTime(date.year, date.month, date.day);
-      state = state.copyWith(tasksByDate: {...state.tasksByDate, normalized: tasks});
-      await loadMonthMarks(month: marksMonth ?? date);
+      await syncToday();
     } catch (e) {
-      debugPrint('回复结束后刷新日历失败: $e');
+      debugPrint('同步日历失败: $e');
     }
   }
 
-  Future<void> syncTodayIfNeeded() async { await syncToday(); }
-
   // 同步今天起 30 天内的所有任务到系统日历，返回同步条数（-1=失败）
   Future<int> syncToday() async {
     // 测试模式：不写系统日历、不排通知，真实日历和提醒不受影响（user/test-account-mode）
     if (TestMode.active) return 0;
-    final tasks = await _fetchUpcoming();
+    final tasks = await _upcoming();
+    if (tasks == null) return -1;
     final reminders = _runReminders(tasks);
     var success = false;
     try {
@@ -140,25 +184,26 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
       final today = _dateToStr(DateTime.now());
       final withTime = tasks.where((t) => t.startTime != null && t.endTime != null).length;
       await _reportAck(today, withTime, 1);
-      final now = DateTime.now();
-      final todayNorm = DateTime(now.year, now.month, now.day);
-      final todayTasks = tasks.where((t) {
-        final d = DateTime.tryParse(t.periodStart);
-        return d != null && DateTime(d.year, d.month, d.day) == todayNorm;
-      }).toList();
-      state = state.copyWith(
-        tasksByDate: {...state.tasksByDate, todayNorm: todayTasks},
-      );
       return withTime;
     }
     return -1;
   }
 
+  /// 今天起 30 天的任务。晚到的、换了人的返回 null：别拿去写系统日历、排提醒
+  Future<List<Task>?> _upcoming() async {
+    final turn = ++_asked;
+    final tasks = await _fetchUpcoming();
+    if (_outdated('upcoming', turn)) return null;
+    _got['upcoming'] = turn;
+    return tasks;
+  }
+
   // 用户勾选完成状态之后：只重取任务并重排通知，不同步系统日历，也不上报同步确认
   Future<void> refreshReminders() async {
     if (TestMode.active) return;
     try {
-      await _runReminders(await _fetchUpcoming());
+      final tasks = await _upcoming();
+      if (tasks != null) await _runReminders(tasks);
     } catch (e) {
       debugPrint('任务通知重排失败: $e');
     }
@@ -184,15 +229,17 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
     if (!_completionInFlight.add(taskId)) return;
     final target = completed ? 2 : 1;
     final previous = _patchTaskStatus(taskId, target);
+    _edits[taskId] = (status: target, doneAt: null);
     try {
       await _setCompletion(taskId, completed);
+      _edits[taskId] = (status: target, doneAt: ++_asked);
     } catch (_) {
+      _edits.remove(taskId);
       if (previous != null) _patchTaskStatus(taskId, previous);
       rethrow;
     } finally {
       _completionInFlight.remove(taskId);
     }
-    _patchTaskStatus(taskId, target);
     // 重排通知放到后台，不让调用方（详情页的「正在处理」标记）等它；refreshReminders 自己吞掉所有错误
     unawaited(refreshReminders());
   }
@@ -203,24 +250,20 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
   Future<void> deleteTask(String taskId) async {
     if (!_deleteInFlight.add(taskId)) return;
     final removed = _removeLocally(taskId);
+    _edits[taskId] = (status: null, doneAt: null);
+    _deletedAt = ++_asked;
     try {
       await _deleteRequest(taskId);
+      _edits[taskId] = (status: null, doneAt: _deletedAt = ++_asked);
     } catch (_) {
+      _edits.remove(taskId);
       if (removed != null) _restoreLocally(removed);
       rethrow;
     } finally {
       _deleteInFlight.remove(taskId);
     }
     // 删除之后系统日历里的事件和待发提醒也要清掉；放到后台，不让调用方等，失败不影响删除结果
-    unawaited(_syncAfterDelete());
-  }
-
-  Future<void> _syncAfterDelete() async {
-    try {
-      await syncToday();
-    } catch (e) {
-      debugPrint('删除任务后同步失败: $e');
-    }
+    unawaited(syncTodayIfNeeded());
   }
 
   _RemovedTask? _removeLocally(String taskId) {
@@ -281,5 +324,6 @@ class _RemovedTask {
 }
 
 final calendarProvider = StateNotifierProvider<CalendarNotifier, CalendarState>((ref) {
+  ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：上一个人的任务不能留着
   return CalendarNotifier();
 });
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index d682b945..04b51dcc 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -264,9 +264,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
 final chatProvider = StateNotifierProvider<ChatNotifier, ChatState>((ref) {
   ref.watch(authProvider.select((s) => s.user?.id)); // 换了人就整个重来：列表里有只在本机的消息，不能留给下一个人
   return ChatNotifier(
-    onMessageDone: () async {
-      await ref.read(calendarProvider.notifier).syncToday();
-    },
+    onMessageDone: () => ref.read(calendarProvider.notifier).syncFromChat(),
     onReplyEnded: ({required outOfCredits}) {
       final billing = ref.read(billingProvider.notifier);
       if (outOfCredits) billing.markEmpty();
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1585 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "日历页分清在取、没取到、真的没有安排"
```

### Task 6：日期和时间跟着语言写，晚上不再说「早上好」（tasks.md 2.2，手机和网页）

**文件：**
- 新建：`frontend/test/dates_follow_language_test.dart`
- 修改：`frontend/lib/l10n/date_text.dart`
- 修改：`frontend/lib/pages/calendar/calendar_page.dart`
- 修改：`frontend/lib/pages/calendar/task_detail_page.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`
- 修改：`frontend/lib/pages/chat/greetings.dart`
- 修改：`frontend/lib/pages/settings/settings_page.dart`
- 修改：`frontend/test/chat_greetings_test.dart`
- 修改：`frontend/test/date_text_test.dart`
- 修改：`web/src/chat/chat.test.ts`
- 修改：`web/src/chat/greeting.ts`
- 修改：`web/src/chat/store.tsx`

**接口：**
- 产出：`clockText(time)`、`clockRangeText(start, end)`；`Greeting`、`dueGreeting(now, {morning, night, said}) → ({Greeting kind, String key})?`（任务 10 把 `key` 改成 `keys`）；网页 `pickGreeting` 参数不变。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/chat_greetings_test.dart b/frontend/test/chat_greetings_test.dart
index afb532a4..1adda287 100644
--- a/frontend/test/chat_greetings_test.dart
+++ b/frontend/test/chat_greetings_test.dart
@@ -19,9 +19,9 @@ void main() {
     expect(morningEmptyGreeting(en), isNot(contains(RegExp(r'[一-鿿]'))));
   });
 
-  test('晨间问候：最多列 3 条，超过时写总数，带开始时间', () {
+  test('Scenario 问候里的时间：最多列 3 条，超过时写总数，开始时间写到分', () {
     final tasks = [
-      makeTask(id: '1', title: '写周报', startTime: '09:00'),
+      makeTask(id: '1', title: '写周报', startTime: '09:00:00'),
       makeTask(id: '2', title: '健身', startTime: null),
       makeTask(id: '3', title: '读书', startTime: null),
       makeTask(id: '4', title: '开会', startTime: null),
@@ -38,6 +38,39 @@ void main() {
     expect(textEn.replaceAll(RegExp('写周报|健身|读书|开会'), ''), isNot(contains(RegExp(r'[一-鿿]'))));
   });
 
+  group('什么时候问候', () {
+    late Set<String> said;
+    setUp(() => said = {});
+    // 到这个时间打开聊天页：该说的说了就记下
+    Greeting? open(int hour, [int minute = 0, String night = '21:00:00']) {
+      final due = dueGreeting(DateTime(2026, 12, 24, hour, minute), morning: '07:30:00', night: night, said: said.contains);
+      if (due != null) said.add(due.key);
+      return due?.kind;
+    }
+
+    test('没到早上的时间：三种都没有', () => expect([open(0), open(7, 29)], [null, null]));
+    test('早上一次，之后每两小时一次进展', () {
+      expect([open(7, 30), open(8), open(8, 30), open(9, 59), open(10)],
+          [Greeting.morning, Greeting.progress, null, null, Greeting.progress]);
+      expect(said, contains('day_greeting_2026-12-24'));
+    });
+    test('Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」', () {
+      expect([open(21, 30), open(21, 31), open(23, 59)], [Greeting.evening, null, null]);
+    });
+    test('晚间总结按分钟算', () {
+      expect([open(21, 0, '21:30:00'), open(21, 29, '21:30:00'), open(21, 30, '21:30:00')],
+          [Greeting.morning, Greeting.progress, Greeting.evening]);
+    });
+    test('晚间总结说过以后又改晚了：不再问进展', () {
+      open(8);
+      expect(open(21), Greeting.evening);
+      expect(open(21, 5, '23:00:00'), isNull);
+    });
+    test('晚间总结设在零点以后：当天到不了，早上照常说早上好', () {
+      expect([open(8, 0, '00:30:00'), open(23, 0, '00:30:00')], [Greeting.morning, Greeting.progress]);
+    });
+  });
+
   test('晚间总结和日间进展问候有英文', () {
     for (final text in [eveningGreeting(en), progressGreeting(en)]) {
       expect(text, isNot(contains(RegExp(r'[一-鿿]'))));
diff --git a/frontend/test/date_text_test.dart b/frontend/test/date_text_test.dart
index 5f06082b..dd01108e 100644
--- a/frontend/test/date_text_test.dart
+++ b/frontend/test/date_text_test.dart
@@ -16,6 +16,12 @@ void main() {
     expect(yearMonthDayText(d, 'zh'), '2026年12月19日');
   });
 
+  test('时间写到分：服务端给的带秒', () {
+    expect([for (final t in ['09:00:00', '09:00', '9:5']) clockText(t)], ['09:00', '09:00', '9:5']);
+    expect(clockRangeText('09:00:00', '10:30:00'), '09:00 - 10:30');
+    expect(clockRangeText('09:00:00', null), '09:00');
+  });
+
   test('英文没有月、日字样', () {
     expect(monthDayText(d, 'en'), 'Dec 19');
     expect(yearMonthText(d, 'en'), 'December 2026');
diff --git a/frontend/test/dates_follow_language_test.dart b/frontend/test/dates_follow_language_test.dart
new file mode 100644
index 00000000..2396e21a
--- /dev/null
+++ b/frontend/test/dates_follow_language_test.dart
@@ -0,0 +1,106 @@
+import 'package:flutter/material.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/task.dart';
+import 'package:mysecretary/pages/calendar/calendar_page.dart';
+import 'package:mysecretary/pages/calendar/task_detail_page.dart';
+import 'package:mysecretary/providers/calendar_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/theme/app_theme.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/task_fixtures.dart';
+
+void main() {
+  final now = DateTime.now();
+  final today = now.toIso8601String().substring(0, 10);
+  late FakeHttp http;
+
+  setUp(() {
+    SharedPreferences.setMockInitialValues({});
+    FlutterSecureStorage.setMockInitialValues({});
+    ApiService().init(httpClientAdapter: http = FakeHttp());
+  });
+
+  Future<void> show(WidgetTester tester, Widget page, {Locale locale = testZh, double textScale = 1, List<Task> tasks = const []}) async {
+    tester.view.physicalSize = const Size(402, 1200);
+    tester.view.devicePixelRatio = 1.0;
+    addTearDown(tester.view.reset);
+    await tester.pumpWidget(ProviderScope(
+      overrides: [
+        calendarProvider.overrideWith((ref) => CalendarNotifier(
+              fetchUpcoming: () async => [],
+              syncCalendar: (_) async => false,
+              scheduleReminders: (_) async {},
+              fetchDayTasks: (_) async => tasks,
+              fetchMarks: (_) async => {},
+            )),
+      ],
+      child: testMaterialApp(
+        theme: AppTheme.light,
+        locale: locale,
+        home: MediaQuery.withClampedTextScaling(minScaleFactor: textScale, maxScaleFactor: textScale, child: page),
+      ),
+    ));
+    await tester.pumpAndSettle();
+  }
+
+  // 从左到右那一行星期
+  List<String> weekdays(WidgetTester tester, List<String> names) {
+    final found = [for (final n in names) (n, tester.getCenter(find.text(n)).dx)]..sort((a, b) => a.$2.compareTo(b.$2));
+    return [for (final f in found) f.$1];
+  }
+
+  testWidgets('Scenario 中文界面：月份和星期是中文', (tester) async {
+    await show(tester, const CalendarPage());
+    expect(find.text('${now.year}年${now.month}月'), findsNWidgets(2)); // 顶上的小字和月历的标题
+    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
+    expect(weekdays(tester, names), names);
+  });
+
+  testWidgets('英文界面：月份和星期是英文', (tester) async {
+    await show(tester, const CalendarPage(), locale: testEn);
+    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
+    expect(weekdays(tester, names), names);
+    expect(find.textContaining('月'), findsNothing);
+  });
+
+  testWidgets('星期那一行放得下字，系统字号调大了也不切掉', (tester) async {
+    const style = AppText.captionStrong;
+    for (final scale in [1.0, 1.3, 2.0]) {
+      await show(tester, const CalendarPage(), textScale: scale);
+      if (scale > 1) tester.takeException(); // 最上面的标题栏在大字号下放不下，原来就这样，这里只看星期那一行
+      expect(tester.getSize(find.text('周日')).height, greaterThanOrEqualTo((style.fontSize! * scale * style.height!).floorToDouble()),
+          reason: '字号 $scale 倍');
+      await tester.pumpWidget(const SizedBox());
+    }
+  });
+
+  testWidgets('Scenario 有时间的任务：日历卡片写到分，没有结束时间的只写开始', (tester) async {
+    await show(tester, const CalendarPage(), tasks: [
+      makeTask(id: 'a', periodStart: today, startTime: '09:00:00', endTime: '10:00:00'),
+      makeTask(id: 'b', periodStart: today, startTime: '20:30:00', endTime: null),
+    ]);
+    expect(find.text('09:00 - 10:00'), findsOneWidget);
+    expect(find.text('20:30'), findsOneWidget);
+  });
+
+  testWidgets('任务详情：时间写到分；Scenario 有上级目标的任务：从大到小', (tester) async {
+    // 服务端给的顺序：年、月、周
+    http.bodyOf = (_) => {
+          ...taskToJson(makeTask(id: 't1', title: '开会', startTime: '09:00:00', endTime: '10:00:00')),
+          'ancestors': [
+            for (final (i, title) in ['练出好身体', '每周跑三次', '这周跑两次'].indexed)
+              taskToJson(makeTask(id: 'g$i', level: i + 1, title: title)),
+          ],
+        };
+    await show(tester, const TaskDetailPage(taskId: 't1'));
+    expect(find.text('09:00 - 10:00'), findsOneWidget);
+    final chain = [
+      for (final t in tester.widgetList<Text>(find.textContaining(RegExp('^[年月周日]: ')))) t.data,
+    ];
+    expect(chain, ['年: 练出好身体', '月: 每周跑三次', '周: 这周跑两次', '日: 开会']);
+  });
+}
diff --git a/web/src/chat/chat.test.ts b/web/src/chat/chat.test.ts
index 3fb291b3..92284aa9 100644
--- a/web/src/chat/chat.test.ts
+++ b/web/src/chat/chat.test.ts
@@ -25,7 +25,8 @@ describe('readSse', () => {
 
 describe('pickGreeting', () => {
   const user = { morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' };
-  const at = (h: number) => new Date(2026, 11, 24, h);
+  const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m);
+  const night = (nightSummaryTime: string) => ({ ...user, nightSummaryTime });
   beforeEach(() => localStorage.clear());
   it('时间不到不问候', () => expect(pickGreeting(at(6), user, 'u1')).toBeNull());
   it('晨间一次，之后每两小时一次进展', () => {
@@ -33,9 +34,23 @@ describe('pickGreeting', () => {
     expect(pickGreeting(at(10), user, 'u1')).toBe('progress');
     expect(pickGreeting(at(11), user, 'u1')).toBeNull();
   });
-  it('晚间总结一次', () => {
-    expect(pickGreeting(at(22), user, 'u1')).toBe('evening');
-    expect(pickGreeting(at(22), user, 'u1')).toBe('morning');
+  it('Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」', () => {
+    expect(pickGreeting(at(21, 30), user, 'u1')).toBe('evening');
+    expect(pickGreeting(at(21, 31), user, 'u1')).toBeNull();
+    expect(pickGreeting(at(23, 59), user, 'u1')).toBeNull();
+  });
+  it('晚间总结按分钟算', () => {
+    expect(pickGreeting(at(21), night('21:30:00'), 'u1')).toBe('morning');
+    expect(pickGreeting(at(21, 30), night('21:30:00'), 'u1')).toBe('evening');
+  });
+  it('晚间总结说过以后又改晚了：不再问进展', () => {
+    expect(pickGreeting(at(8), user, 'u1')).toBe('morning');
+    expect(pickGreeting(at(21), user, 'u1')).toBe('evening');
+    expect(pickGreeting(at(21, 5), night('23:00:00'), 'u1')).toBeNull();
+  });
+  it('晚间总结设在零点以后：当天到不了，早上照常说早上好', () => {
+    expect(pickGreeting(at(8), night('00:30:00'), 'u1')).toBe('morning');
+    expect(pickGreeting(at(23), night('00:30:00'), 'u1')).toBe('progress');
   });
   it('当天记录按账户分开', () => {
     expect(pickGreeting(at(8), user, 'u1')).toBe('morning');
@@ -148,7 +163,7 @@ describe('聊天状态', () => {
     fetchMock.mockReset();
     fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
       if (url === '/api/billing/quota') return json({ balance });
-      if (url === '/api/tasks/today') return json({ tasks: [{ title: '周会', startTime: '10:00' }] });
+      if (url === '/api/tasks/today') return json({ tasks: [{ title: '周会', startTime: '10:00:00' }] });
       if (url === 'https://curryxu.com/api/auth/refresh') return json({ success: true });
       if (url === '/api/plugins/daily-cards') return daily();
       if (init.method === 'POST') return reply();
@@ -360,13 +375,19 @@ describe('聊天状态', () => {
     expect(chat.current.hasMore).toBe(true);
   });
 
-  it('晚间总结之后同一时段再打开，晨间问候照常补上', async () => {
+  it('晚上才第一次打开主页：只有晚间总结，再打开也不补早上的', async () => {
     vi.setSystemTime(new Date(2026, 11, 24, 22));
     const chat = setup();
     await act(() => chat.current.open(user));
     await act(() => chat.current.open(user));
-    expect(count(chat)).toBe(2);
-    expect(contents(chat)[1]).toContain('周会');
+    expect(count(chat)).toBe(1);
+    expect(contents(chat)[0]).not.toContain('早上好');
+  });
+
+  it('Scenario 问候里的时间：写到分，不带秒', async () => {
+    const chat = setup();
+    await act(() => chat.current.open(user));
+    expect(contents(chat)[0]).toContain('• 周会（10:00）');
   });
 
   it('同一时段压下的进展问候不记为已显示', async () => {
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/chat_greetings_test.dart test/date_text_test.dart test/dates_follow_language_test.dart`；`cd web && ./node_modules/.bin/vitest run src/chat/chat.test.ts`

预期：编译不过，因为要测的东西还没有：`test/chat_greetings_test.dart`、`test/date_text_test.dart`；
4 条失败，都因为还没有这个功能：

- dates_follow_language_test.dart：Scenario 中文界面：月份和星期是中文
- dates_follow_language_test.dart：星期那一行放得下字，系统字号调大了也不切掉
- dates_follow_language_test.dart：Scenario 有时间的任务：日历卡片写到分，没有结束时间的只写开始
- dates_follow_language_test.dart：任务详情：时间写到分；Scenario 有上级目标的任务：从大到小；
网页 6 条失败：

- src/chat/chat.test.ts > pickGreeting > Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」
- src/chat/chat.test.ts > pickGreeting > 晚间总结按分钟算
- src/chat/chat.test.ts > pickGreeting > 晚间总结设在零点以后：当天到不了，早上照常说早上好
- src/chat/chat.test.ts > 聊天状态 > open 并发或马上再调一次，只问候一次
- src/chat/chat.test.ts > 聊天状态 > 晚上才第一次打开主页：只有晚间总结，再打开也不补早上的
- src/chat/chat.test.ts > 聊天状态 > Scenario 问候里的时间：写到分，不带秒

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/l10n/date_text.dart b/frontend/lib/l10n/date_text.dart
index 39100504..bf64aac8 100644
--- a/frontend/lib/l10n/date_text.dart
+++ b/frontend/lib/l10n/date_text.dart
@@ -3,3 +3,7 @@ import 'package:intl/intl.dart';
 String monthDayText(DateTime d, String locale) => DateFormat.MMMd(locale).format(d);
 String yearMonthText(DateTime d, String locale) => DateFormat.yMMMM(locale).format(d);
 String yearMonthDayText(DateTime d, String locale) => DateFormat.yMMMd(locale).format(d);
+
+/// 服务端的时间带秒（09:00:00），给人看的写到分
+String clockText(String time) => time.length > 5 ? time.substring(0, 5) : time;
+String clockRangeText(String start, String? end) => [start, if (end != null) end].map(clockText).join(' - ');
diff --git a/frontend/lib/pages/calendar/calendar_page.dart b/frontend/lib/pages/calendar/calendar_page.dart
index e1571ccb..9fdeb6bb 100644
--- a/frontend/lib/pages/calendar/calendar_page.dart
+++ b/frontend/lib/pages/calendar/calendar_page.dart
@@ -72,6 +72,7 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
     final c = context.colors;
     final l = context.l10n;
     final locale = Localizations.localeOf(context).languageCode;
+    final weekdayStyle = AppText.captionStrong.copyWith(color: c.textWeak);
 
     ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
       if (next != prev) ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay);
@@ -149,6 +150,9 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
                 Card(
                   margin: const EdgeInsets.all(16),
                   child: TableCalendar<Task>(
+                    locale: locale,
+                    // 自带的 16 放不下中文，系统字号调大了也要跟着高
+                    daysOfWeekHeight: (MediaQuery.textScalerOf(context).scale(weekdayStyle.fontSize!) * weekdayStyle.height!).ceilToDouble() + 4,
                     firstDay: DateTime.now().subtract(const Duration(days: 365)),
                     lastDay: DateTime.now().add(const Duration(days: 365)),
                     focusedDay: _focusedDay,
@@ -193,8 +197,8 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
                       ),
                     ),
                     daysOfWeekStyle: DaysOfWeekStyle(
-                      weekdayStyle: AppText.captionStrong.copyWith(color: c.textWeak),
-                      weekendStyle: AppText.captionStrong.copyWith(color: c.textWeak),
+                      weekdayStyle: weekdayStyle,
+                      weekendStyle: weekdayStyle,
                     ),
                     calendarStyle: CalendarStyle(
                       outsideDaysVisible: false,
@@ -430,7 +434,7 @@ class _TaskCard extends StatelessWidget {
                           Icon(Icons.access_time_rounded, size: 12, color: c.textWeak),
                           const SizedBox(width: 4),
                           Text(
-                            '${task.startTime}${task.endTime != null ? ' - ${task.endTime}' : ''}',
+                            clockRangeText(task.startTime!, task.endTime),
                             style: AppText.caption.copyWith(color: c.textWeak),
                           ),
                           if (task.estimatedDurationMin != null) ...[
diff --git a/frontend/lib/pages/calendar/task_detail_page.dart b/frontend/lib/pages/calendar/task_detail_page.dart
index 0cb55fab..b6156bc8 100644
--- a/frontend/lib/pages/calendar/task_detail_page.dart
+++ b/frontend/lib/pages/calendar/task_detail_page.dart
@@ -1,6 +1,7 @@
 import 'package:flutter/material.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import '../../l10n/app_language.dart';
+import '../../l10n/date_text.dart';
 import '../../l10n/l10n_ext.dart';
 import '../../models/chat_context.dart';
 import '../../providers/calendar_provider.dart';
@@ -232,7 +233,7 @@ class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
         ],
         // 时间信息
         if (task.startTime != null) ...[
-          _infoRow(Icons.access_time, l.taskDetailTimeRange, '${task.startTime} - ${task.endTime ?? ''}'),
+          _infoRow(Icons.access_time, l.taskDetailTimeRange, clockRangeText(task.startTime!, task.endTime)),
         ],
         _infoRow(Icons.date_range, l.taskDetailPeriodLabel, task.periodStart == task.periodEnd
             ? task.periodStart
@@ -300,7 +301,7 @@ class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
   Widget _buildBreadcrumb(List<Task> ancestors, Task current) {
     final c = context.colors;
     final l = context.l10n;
-    final all = [...ancestors.reversed, current];
+    final all = [...ancestors, current]; // 服务端给的就是年、月、周
     return Wrap(
       spacing: 4,
       runSpacing: 4,
diff --git a/frontend/lib/pages/chat/chat_page.dart b/frontend/lib/pages/chat/chat_page.dart
index a8feaa7c..ea1e1815 100644
--- a/frontend/lib/pages/chat/chat_page.dart
+++ b/frontend/lib/pages/chat/chat_page.dart
@@ -70,54 +70,31 @@ class _ChatPageState extends ConsumerState<ChatPage> {
 
   Future<void> _checkAndSendGreeting() async {
     final l = context.l10n;
+    final chat = ref.read(chatProvider.notifier);
     final prefs = await SharedPreferences.getInstance();
-    final today = _todayStr();
+    if (!mounted) return;
     final user = ref.read(authProvider).user;
     if (user == null) return;
 
-    final now = TimeOfDay.now();
-    final morningParts = user.morningGreetingTime.split(':');
-    final nightParts = user.nightSummaryTime.split(':');
-    final morningH = int.parse(morningParts[0]);
-    final morningM = int.parse(morningParts[1].split(':')[0]);
-    final nightH = int.parse(nightParts[0]);
-
-    final nowMinutes = now.hour * 60 + now.minute;
-    final morningMinutes = morningH * 60 + morningM;
-    final nightMinutes = nightH * 60;
-
-    final dayGreetingKey = 'day_greeting_$today';
-    final nightGreetingKey = 'night_greeting_$today';
-    final dayGreetingDone = prefs.getBool(dayGreetingKey) ?? false;
-    final nightGreetingDone = prefs.getBool(nightGreetingKey) ?? false;
-
-    if (nowMinutes < morningMinutes) {
-      // 阈值之前，不触发问候
-      return;
-    }
-
-    if (nowMinutes >= nightMinutes && !nightGreetingDone) {
-      // 晚间总结问候
-      await prefs.setBool(nightGreetingKey, true);
-      ref.read(chatProvider.notifier).addProactiveGreeting(eveningGreeting(l));
-    } else if (!dayGreetingDone && nowMinutes >= morningMinutes) {
-      // 日间首次问候
-      await prefs.setBool(dayGreetingKey, true);
-      final tasks = await ApiService().getTodayTasks();
-      if (tasks.isEmpty) {
-        ref.read(chatProvider.notifier).addProactiveGreeting(morningEmptyGreeting(l));
-      } else {
-        ref.read(chatProvider.notifier).addProactiveGreeting(morningGreeting(l, tasks));
-      }
-    } else if (dayGreetingDone && !nightGreetingDone && nowMinutes >= morningMinutes) {
-      // 日间进展问候，每 2 小时最多触发一次
-      final progressKey = 'progress_greeting_${today}_${now.hour ~/ 2}';
-      final progressDone = prefs.getBool(progressKey) ?? false;
-      if (!progressDone) {
-        await prefs.setBool(progressKey, true);
-        ref.read(chatProvider.notifier).addProactiveGreeting(progressGreeting(l));
-      }
+    final due = dueGreeting(
+      DateTime.now(),
+      morning: user.morningGreetingTime,
+      night: user.nightSummaryTime,
+      said: (key) => prefs.getBool(key) ?? false,
+    );
+    if (due == null) return;
+    await prefs.setBool(due.key, true);
+    final String text;
+    switch (due.kind) {
+      case Greeting.evening:
+        text = eveningGreeting(l);
+      case Greeting.progress:
+        text = progressGreeting(l);
+      case Greeting.morning:
+        final tasks = await ApiService().getTodayTasks();
+        text = tasks.isEmpty ? morningEmptyGreeting(l) : morningGreeting(l, tasks);
     }
+    if (chat.mounted) chat.addProactiveGreeting(text); // 等的时候换了账户，就不说了
   }
 
   /// 加载插件每日卡片：先刷新插件列表，有每日卡片插件才请求，同一天只显示一次
diff --git a/frontend/lib/pages/chat/greetings.dart b/frontend/lib/pages/chat/greetings.dart
index 22b14609..8f67c3a6 100644
--- a/frontend/lib/pages/chat/greetings.dart
+++ b/frontend/lib/pages/chat/greetings.dart
@@ -1,6 +1,36 @@
 import '../../l10n/app_localizations.dart';
+import '../../l10n/date_text.dart';
 import '../../models/task.dart';
 
+enum Greeting { morning, progress, evening }
+
+/// 这时候打开聊天页该说哪一句，没有就是 null。key 用来记「今天说过了」，said 查它说过没有。
+/// 网页的 greeting.ts 是同样的规则
+({Greeting kind, String key})? dueGreeting(
+  DateTime now, {
+  required String morning,
+  required String night,
+  required bool Function(String key) said,
+}) {
+  final minutes = now.hour * 60 + now.minute;
+  final start = _minutesOf(morning);
+  if (minutes < start) return null;
+  var end = _minutesOf(night);
+  if (end <= start) end = 24 * 60; // 设在零点以后的，当天到不了
+  final day = now.toIso8601String().substring(0, 10);
+  final dayKey = 'day_greeting_$day', nightKey = 'night_greeting_$day';
+  // 过了晚间总结的时间，不再补「早上好」
+  if (minutes >= end) return said(nightKey) ? null : (kind: Greeting.evening, key: nightKey);
+  if (!said(dayKey)) return (kind: Greeting.morning, key: dayKey);
+  final progressKey = 'progress_greeting_${day}_${now.hour ~/ 2}'; // 每两小时最多一次
+  return said(nightKey) || said(progressKey) ? null : (kind: Greeting.progress, key: progressKey);
+}
+
+int _minutesOf(String time) {
+  final parts = time.split(':');
+  return int.parse(parts[0]) * 60 + int.parse(parts[1]);
+}
+
 String eveningGreeting(AppLocalizations l) => l.chatGreetingEvening;
 
 String morningEmptyGreeting(AppLocalizations l) => l.chatGreetingMorningEmpty;
@@ -10,7 +40,7 @@ String progressGreeting(AppLocalizations l) => l.chatGreetingProgress;
 String morningGreeting(AppLocalizations l, List<Task> tasks) {
   final titles = tasks
       .take(3)
-      .map((t) => '• ${t.title}${t.startTime != null ? l.chatGreetingStartTime(t.startTime!) : ''}')
+      .map((t) => '• ${t.title}${t.startTime != null ? l.chatGreetingStartTime(clockText(t.startTime!)) : ''}')
       .join('\n');
   final more = tasks.length > 3 ? '\n${l.chatGreetingTotal(tasks.length)}' : '';
   return l.chatGreetingMorning(titles, more);
diff --git a/frontend/lib/pages/settings/settings_page.dart b/frontend/lib/pages/settings/settings_page.dart
index 1539eef3..2b070b3c 100644
--- a/frontend/lib/pages/settings/settings_page.dart
+++ b/frontend/lib/pages/settings/settings_page.dart
@@ -2,6 +2,7 @@ import 'package:flutter/material.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import 'package:go_router/go_router.dart';
 import 'package:permission_handler/permission_handler.dart';
+import '../../l10n/date_text.dart';
 import '../../l10n/l10n_ext.dart';
 import '../../providers/auth_provider.dart';
 import '../../providers/billing_provider.dart';
@@ -518,7 +519,7 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
             color: c.primarySoft,
             borderRadius: AppRadius.full,
           ),
-          child: Text(value.length > 5 ? value.substring(0, 5) : value,
+          child: Text(clockText(value),
               style: AppText.bodyStrong.copyWith(color: c.primary)),
         ),
       ),
diff --git a/web/src/chat/greeting.ts b/web/src/chat/greeting.ts
index e45356ff..ce749a3f 100644
--- a/web/src/chat/greeting.ts
+++ b/web/src/chat/greeting.ts
@@ -1,20 +1,22 @@
-// 时机与手机端 chat_page.dart 一致
+// 时机与手机端 greetings.dart 一致
 export type Greeting = 'evening' | 'morning' | 'progress';
+const minutesOf = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
 export function pickGreeting(
   now: Date, user: { morningGreetingTime: string; nightSummaryTime: string },
   userId: string, skipProgress = false,
 ): Greeting | null {
-  const [mh, mm] = user.morningGreetingTime.split(':').map(Number);
-  const nightH = Number(user.nightSummaryTime.split(':')[0]);
   const minutes = now.getHours() * 60 + now.getMinutes();
-  if (minutes < mh * 60 + mm) return null;
+  const start = minutesOf(user.morningGreetingTime);
+  const end = minutesOf(user.nightSummaryTime);
+  if (minutes < start) return null;
   const day = `${userId}:${now.toDateString()}`; // 当天记录按账户分开
   const once = (key: string) => {
     if (localStorage.getItem(key)) return false;
     localStorage.setItem(key, '1');
     return true;
   };
-  if (minutes >= nightH * 60 && once(`night:${day}`)) return 'evening';
+  // 过了晚间总结的时间，不再补「早上好」。设在零点以后的，当天到不了
+  if (end > start && minutes >= end) return once(`night:${day}`) ? 'evening' : null;
   if (once(`day:${day}`)) return 'morning';
   if (skipProgress || localStorage.getItem(`night:${day}`)) return null;
   return once(`progress:${day}:${Math.floor(now.getHours() / 2)}`) ? 'progress' : null;
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index 529bf531..1f815f97 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -1,6 +1,6 @@
 import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
 import { api, ApiError, authFetch, testMode } from '../api';
-import { todayKey } from '../calendar/model';
+import { hm, todayKey } from '../calendar/model';
 import { t } from '../i18n';
 import { markShown, shownToday } from '../plugins/daily';
 import { PluginCardRecord } from '../plugins/types';
@@ -95,7 +95,7 @@ function useChatState(reset: () => void) {
     if (kind === 'morning') {
       const tasks = await api<{ tasks: Task[] }>('/tasks/today').then((r) => r.tasks, () => null);
       if (!tasks || talking()) return;
-      const titles = tasks.slice(0, 3).map((x) => `• ${x.title}${x.startTime ? t('greetAt', { time: x.startTime }) : ''}`).join('\n');
+      const titles = tasks.slice(0, 3).map((x) => `• ${x.title}${x.startTime ? t('greetAt', { time: hm(x.startTime) }) : ''}`).join('\n');
       const more = tasks.length > 3 ? `\n${t('greetTotal', { count: tasks.length })}` : '';
       text = tasks.length ? t('greetMorning', { titles, more }) : t('greetEmpty');
     }
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`；网页的三条命令

预期：手机 1597 条通过，规范检查没有新的提示；网页 1174 条通过，类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "月历用中文，时间写到分，过了晚间总结不再补早上好"
```

### Task 7：没连上网时打开 App（tasks.md 3.1）

**文件：**
- 新建：`frontend/lib/pages/login/offline_page.dart`
- 新建：`frontend/test/offline_start_test.dart`
- 修改：`frontend/lib/l10n/app_en.arb`
- 修改：`frontend/lib/l10n/app_localizations.dart`
- 修改：`frontend/lib/l10n/app_localizations_en.dart`
- 修改：`frontend/lib/l10n/app_localizations_zh.dart`
- 修改：`frontend/lib/l10n/app_zh.arb`
- 修改：`frontend/lib/main.dart`
- 修改：`frontend/lib/providers/auth_provider.dart`
- 修改：`frontend/lib/providers/calendar_provider.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`
- 修改：`frontend/lib/services/analytics/usage_events.dart`
- 修改：`frontend/lib/services/api_error.dart`
- 修改：`frontend/lib/services/api_service.dart`
- 修改：`frontend/lib/widgets/pending_task_opener.dart`
- 修改：`frontend/test/api_error_test.dart`
- 修改：`frontend/test/plugin_ask_page_test.dart`

**接口：**
- 产出：`AuthState.offline`（登录还在、没连上的原因）；`ApiService.stillSignedIn(error)`；`failureReasonOf(error)`；路由 `/offline`、`OfflinePage`，按钮的键是 `offline-retry`。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/api_error_test.dart b/frontend/test/api_error_test.dart
index 1e9c1b9a..77ece425 100644
--- a/frontend/test/api_error_test.dart
+++ b/frontend/test/api_error_test.dart
@@ -32,6 +32,20 @@ void main() {
     expect(errorMessageOf(_error({'message': ['email must be an email']})), 'Please check that everything is filled in correctly.');
   });
 
+  test('服务端出错时自己的英文不给用户看', () {
+    final crashed = _error({'statusCode': 500, 'message': 'Internal server error'}, status: 500);
+    expect(errorMessageOf(crashed), '操作失败，请稍后重试');
+    expect(errorMessageOf(crashed, fallback: '提交失败，请稍后重试'), '提交失败，请稍后重试');
+  });
+
+  test('没连上的原因：服务端答复了的用它的说明；没有答复的、续期没连上的（401）都是网络的事', () {
+    const network = '网络连接失败，请检查网络后重试';
+    expect(failureReasonOf(_error({'message': '登录服务暂时不可用'}, status: 503)), '登录服务暂时不可用');
+    expect(failureReasonOf(_error(null, type: DioExceptionType.unknown)), network);
+    expect(failureReasonOf(_error({'message': '登录已失效'}, status: 401)), network);
+    expect(failureReasonOf(const FormatException('Unexpected end of input')), network);
+  });
+
   test('调用方传了 fallback 就用调用方的', () {
     expect(errorMessageOf(_error(null, type: DioExceptionType.unknown), fallback: '登录失败，请重试'), '登录失败，请重试');
   });
diff --git a/frontend/test/offline_start_test.dart b/frontend/test/offline_start_test.dart
new file mode 100644
index 00000000..dc948d6a
--- /dev/null
+++ b/frontend/test/offline_start_test.dart
@@ -0,0 +1,343 @@
+import 'dart:async';
+import 'dart:collection';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter/services.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/l10n/app_language.dart';
+import 'package:mysecretary/main.dart';
+import 'package:mysecretary/pages/calendar/task_detail_page.dart';
+import 'package:mysecretary/pages/chat/chat_page.dart';
+import 'package:mysecretary/pages/login/login_page.dart';
+import 'package:mysecretary/pages/login/offline_page.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/language_provider.dart';
+import 'package:mysecretary/providers/task_reminder_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/services/test_mode.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/english_render.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/reminder_fakes.dart';
+import 'support/task_fixtures.dart';
+
+const _calendarChannel = MethodChannel('com.example.mysecretary/calendar');
+const _noNetwork = '网络连接失败，请检查网络后重试';
+const _title = '暂时连不上';
+const _kept = '你的登录还在，连上以后接着用。';
+
+/// 有的安卓手机换机、恢复备份以后，存的东西解不开
+class _Unreadable extends MapView<String, String> {
+  _Unreadable() : super({});
+
+  @override
+  String? operator [](Object? key) => throw PlatformException(code: 'BadPadding');
+}
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  const storage = FlutterSecureStorage();
+  late FakeHttp http;
+  late bool offline; // 没有网：什么都发不出去
+  late int tried; // 连了几次
+  late Map<String, int> status; // 某个接口出错
+  late Map<String, Object> bodies;
+  late int signedOut;
+  late AuthNotifier auth;
+
+  // 手机的时区和账号上的不一样，登录以后会去改一次
+  Map<String, Object?> me(String id) =>
+      {'id': id, 'nickname': id == '1' ? '小明' : '测试账户', 'timezone': 'Asia/Shanghai', 'isTestAccount': id != '1'};
+
+  setUp(() {
+    final now = DateTime.now();
+    final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
+    SharedPreferences.setMockInitialValues({'day_greeting_$today': true, 'night_greeting_$today': true, 'copy_hint_done': true});
+    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
+    offline = false;
+    tried = 0;
+    status = {};
+    bodies = {'/chat/messages': <Object>[], '/plugins': <Object>[], '/auth/refresh': {'accessToken': 'a2', 'refreshToken': 'r2'}};
+    http = FakeHttp()
+      ..beforeFetch = ((o) async {
+        if (o.path == '/users/me') tried++;
+        if (offline) throw DioException.connectionError(requestOptions: o, reason: '断网了');
+      })
+      ..statusOf = ((o) => status[o.path] ?? 200)
+      ..bodyOf = ((o) => o.path == '/users/me' && status[o.path] == null
+          ? me(o.headers['X-Test-Account'] == '1' ? '99' : '1')
+          : bodies[o.path] ?? {'tasks': <Object>[], 'marks': <String, int>{}, 'success': true});
+    signedOut = 0;
+    auth = AuthNotifier(onSignedOut: () async => signedOut++);
+    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth.sessionExpired());
+    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, (_) async => 0);
+  });
+  tearDown(() {
+    TestMode.active = false;
+    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_calendarChannel, null);
+  });
+
+  // ignore: invalid_use_of_protected_member
+  AuthState now() => auth.state;
+  Future<Map<String, String>> kept() => storage.readAll();
+
+  group('启动时看登录还在不在', () {
+    test('没有网：登录还在，写原因；不清本机的登录，也不清通知', () async {
+      offline = true;
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline, now().isLoading], [false, _noNetwork, false]);
+      expect(await kept(), {'access_token': 'a', 'refresh_token': 'r'});
+      expect(signedOut, 0);
+    });
+
+    test('Scenario 服务端正在出错：登录留着；不把服务端自己的英文写出来', () async {
+      for (final body in [<String, Object>{}, {'statusCode': 500, 'message': 'Internal server error'}]) {
+        status['/users/me'] = 503;
+        bodies['/users/me'] = body;
+        await auth.checkAuth();
+        expect([now().isLoggedIn, now().offline], [false, '操作失败，请稍后重试']);
+      }
+      bodies['/users/me'] = {'message': '登录服务暂时不可用'};
+      await auth.checkAuth();
+      expect(now().offline, '登录服务暂时不可用'); // 服务端给用户看的话照用
+      expect((await kept())['refresh_token'], 'r');
+    });
+
+    test('登录要续期、续期没能完成（登录服务连不上、出错）：登录留着', () async {
+      status = {'/users/me': 401, '/auth/refresh': 502};
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, _noNetwork]);
+      expect((await kept())['refresh_token'], 'r');
+    });
+
+    test('Scenario 登录真的失效了：算退出登录', () async {
+      status = {'/users/me': 401, '/auth/refresh': 401};
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, null]);
+      expect(await kept(), isEmpty);
+    });
+
+    test('续上了服务端还是不认，或者根本没法续期：到登录页重新登录，不能困在连不上', () async {
+      status = {'/users/me': 401};
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, null]);
+
+      FlutterSecureStorage.setMockInitialValues({'access_token': 'a'});
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, null]);
+    });
+
+    test('手机里存的登录读不出来：到登录页，不能停在启动画面', () async {
+      FlutterSecureStorage.setMockInitialValues(_Unreadable());
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, null]);
+    });
+
+    test('本来就没登录：没有网也是登录页', () async {
+      FlutterSecureStorage.setMockInitialValues({});
+      offline = true;
+      await auth.checkAuth();
+      expect([now().isLoggedIn, now().offline], [false, null]);
+    });
+
+    test('再连的途中原因还在，连上了才收起来', () async {
+      offline = true;
+      await auth.checkAuth();
+      final seen = <String?>[];
+      final stop = auth.addListener((s) => seen.add(s.offline), fireImmediately: false);
+      await auth.checkAuth();
+      offline = false;
+      await auth.checkAuth();
+      stop();
+      expect(seen, [_noNetwork, _noNetwork, _noNetwork, null]); // 每次先记「正在连」，再是结果
+      expect(now().user?.nickname, '小明');
+    });
+
+    test('资料取到了，只是改时区没成：照样算登录着', () async {
+      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
+          const MethodChannel('com.example.mysecretary/speech'), (_) async => 'Asia/Tokyo');
+      addTearDown(() => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
+          .setMockMethodCallHandler(const MethodChannel('com.example.mysecretary/speech'), null));
+      status['/users/me/settings'] = 500;
+      await auth.checkAuth();
+      expect(http.requests.map((r) => r.path), contains('/users/me/settings'));
+      expect(now().isLoggedIn, isTrue);
+    });
+
+    test('在测试账户里点切回，正好断了网：测试账户退掉了，停在连不上；连上以后是自己的账户', () async {
+      await storage.write(key: 'test_mode', value: '1');
+      await auth.checkAuth();
+      expect(now().user?.isTestAccount, isTrue);
+      offline = true;
+      expect(await auth.switchBack(), isTrue);
+      expect([now().isLoggedIn, now().offline, TestMode.active], [false, _noNetwork, false]);
+      offline = false;
+      await auth.checkAuth();
+      expect(now().user?.nickname, '小明');
+    });
+  });
+
+  group('连不上页', () {
+    late ProviderContainer container;
+
+    Future<void> run(WidgetTester tester, [int times = 12]) async {
+      for (var i = 0; i < times; i++) {
+        await tester.pump(const Duration(milliseconds: 50));
+      }
+    }
+
+    // main() 做的事：先看登录还在不在，再画界面。tapped 是点了哪条通知启动的
+    Future<void> start(WidgetTester tester, {String? tapped, Override? language}) async {
+      await tester.runAsync(auth.checkAuth);
+      container = ProviderContainer(overrides: [
+        authProvider.overrideWith((_) => auth),
+        language ?? testLanguageOverride,
+        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
+      ]);
+      addTearDown(container.dispose);
+      container.read(pendingTaskOpenProvider.notifier).state = tapped;
+      await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const MySecretaryApp()));
+      await run(tester);
+    }
+
+    void switchBack(WidgetTester tester) {
+      for (final s in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
+        AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
+        tester.binding.handleAppLifecycleStateChanged(s);
+      }
+    }
+
+    List<int> pages() => [for (final t in [OfflinePage, LoginPage, ChatPage]) find.byType(t).evaluate().length];
+    final retry = find.byKey(const Key('offline-retry'));
+
+    testWidgets('Scenario 开着飞行模式打开：说明原因和登录还在，不是登录页', (tester) async {
+      offline = true;
+      await start(tester);
+      expect(pages(), [1, 0, 0]);
+      for (final text in [_title, _noNetwork, _kept, '重试']) {
+        expect(find.text(text), findsOneWidget, reason: text);
+      }
+    });
+
+    testWidgets('点「重试」：正在连时转圈、不能再点；还是没连上就回到「重试」；连上了进聊天页', (tester) async {
+      offline = true;
+      await start(tester);
+      final gate = Completer<void>();
+      http.beforeFetch = (o) async {
+        await gate.future;
+        throw DioException.connectionError(requestOptions: o, reason: '断网了');
+      };
+      await tester.tap(retry);
+      await run(tester, 2);
+      expect(find.descendant(of: retry, matching: find.byType(CircularProgressIndicator)), findsOneWidget);
+      expect(tester.widget<ElevatedButton>(retry).onPressed, isNull);
+      expect(find.text(_noNetwork), findsOneWidget);
+      gate.complete();
+      await run(tester);
+      expect(find.text('重试'), findsOneWidget);
+
+      http.beforeFetch = null;
+      await tester.tap(retry);
+      await run(tester);
+      expect(pages(), [0, 0, 1]);
+    });
+
+    testWidgets('Scenario 连上以后切回 App：自己连上。刚开网络那几秒还不通，会多试几次', (tester) async {
+      offline = true;
+      await start(tester);
+      switchBack(tester);
+      await run(tester, 30); // 1.5 秒，第一次没连上
+      expect(pages(), [1, 0, 0]);
+      offline = false;
+      await run(tester, 30);
+      expect(pages(), [0, 0, 1]);
+    });
+
+    testWidgets('切回来还是没有网：试一阵就停，按钮又能点', (tester) async {
+      offline = true;
+      await start(tester);
+      switchBack(tester);
+      await run(tester, 2);
+      expect(tester.widget<ElevatedButton>(retry).onPressed, isNull);
+      await tester.pump(const Duration(seconds: 15));
+      await run(tester);
+      expect(tester.widget<ElevatedButton>(retry).onPressed, isNotNull);
+      expect(tried, 6); // 启动时一次，切回来五次
+      await tester.pump(const Duration(minutes: 5));
+      expect(tried, 6); // 不在后面一直连
+    });
+
+    testWidgets('正在连的时候又切走再切回来：不同时连两轮', (tester) async {
+      offline = true;
+      await start(tester);
+      switchBack(tester);
+      await run(tester, 2);
+      switchBack(tester);
+      await tester.pump(const Duration(seconds: 15));
+      await run(tester);
+      expect(tried, 6); // 启动时一次，这一轮五次
+    });
+
+    testWidgets('Scenario 点通知打开时没网：连上以后接着打开那条任务，返回是聊天页', (tester) async {
+      offline = true;
+      bodies['/tasks/7'] = {...taskToJson(makeTask(id: '7', title: '开会')), 'ancestors': <Object>[]};
+      await start(tester, tapped: '7');
+      expect(pages(), [1, 0, 0]);
+      expect(find.byType(TaskDetailPage), findsNothing);
+
+      offline = false;
+      await tester.tap(retry);
+      await run(tester, 20);
+      expect(find.byType(TaskDetailPage), findsOneWidget);
+      expect(find.text('开会'), findsWidgets);
+      await tester.tap(find.byType(BackButton));
+      await run(tester, 20);
+      expect(pages(), [0, 0, 1]);
+    });
+
+    testWidgets('停在这一页时登录失效了：重试以后到登录页', (tester) async {
+      offline = true;
+      await start(tester);
+      offline = false;
+      status = {'/users/me': 401, '/auth/refresh': 401};
+      await tester.tap(retry);
+      await run(tester);
+      expect(pages(), [0, 1, 0]);
+    });
+
+    testWidgets('用着用着断了网：不会被带到这一页，也不会退出', (tester) async {
+      await start(tester);
+      expect(pages(), [0, 0, 1]);
+      offline = true;
+      switchBack(tester);
+      await run(tester, 20);
+      expect(pages(), [0, 0, 1]);
+    });
+
+    testWidgets('英文界面没有汉字', (tester) async {
+      AppLanguage.current = 'en';
+      addTearDown(() => AppLanguage.current = 'zh');
+      offline = true;
+      await start(tester, language: languageProvider.overrideWith((ref) => LanguageNotifier(system: 'en')));
+      expect(find.text("Can't connect right now"), findsOneWidget);
+      expect(find.text('Network connection failed. Check your connection and try again.'), findsOneWidget);
+      expectNoCjk(tester);
+    });
+
+    testWidgets('屏幕矮、字号大时放得下，「重试」滚得到', (tester) async {
+      tester.view.physicalSize = const Size(320, 480);
+      tester.view.devicePixelRatio = 1.0;
+      tester.platformDispatcher.textScaleFactorTestValue = 1.6;
+      addTearDown(tester.view.reset);
+      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
+      offline = true;
+      await start(tester);
+      expect(tester.takeException(), isNull);
+      await tester.ensureVisible(retry);
+      expect(retry.hitTestable(), findsOneWidget);
+    });
+  });
+}
diff --git a/frontend/test/plugin_ask_page_test.dart b/frontend/test/plugin_ask_page_test.dart
index b9dd0834..dad6b4d6 100644
--- a/frontend/test/plugin_ask_page_test.dart
+++ b/frontend/test/plugin_ask_page_test.dart
@@ -10,6 +10,7 @@ import 'package:mysecretary/main.dart';
 import 'package:mysecretary/models/chat_context.dart';
 import 'package:mysecretary/pages/legal/legal_reconfirm_page.dart';
 import 'package:mysecretary/pages/login/login_page.dart';
+import 'package:mysecretary/pages/login/offline_page.dart';
 import 'package:mysecretary/pages/plugins/plugin_ask_page.dart';
 import 'package:mysecretary/providers/auth_provider.dart';
 import 'package:mysecretary/providers/chat_provider.dart';
@@ -299,21 +300,22 @@ void main() {
     expect(onPage(find.text(_question)), findsOneWidget);
   });
 
-  testWidgets('App 完全退出、又没有网络：先到登录页；联网登录以后接着打开', (tester) async {
+  testWidgets('App 完全退出、又没有网络：停在连不上页，不用重新登录；联网点「重试」以后接着打开', (tester) async {
     FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
     var offline = true;
     http.beforeFetch = (o) async {
       if (offline) throw DioException.connectionError(requestOptions: o, reason: '断网了');
     };
+    final others = http.bodyOf!;
+    http.bodyOf = (o) => o.path == '/users/me' ? {'id': '1', 'timezone': 'Asia/Shanghai'} : others(o);
     final auth = AuthNotifier(onSignedOut: () async {});
-    await tester.runAsync(auth.checkAuth); // main() 启动时做的事：取不到资料，当作没登录
+    await tester.runAsync(auth.checkAuth); // main() 启动时做的事
     await openApp(tester, auth: () => auth);
-    expect(find.byType(LoginPage), findsOneWidget);
+    expect(find.byType(OfflinePage), findsOneWidget);
     expect(find.byType(PluginAskPage), findsNothing);
 
     offline = false;
-    auth.state = const AuthState(user: testUser);
-    GoRouter.of(tester.element(find.byType(LoginPage))).go('/chat');
+    await tester.tap(find.text('重试'));
     await settle(tester);
     expect(onPage(find.text(_question)), findsOneWidget);
   });
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/api_error_test.dart test/offline_start_test.dart test/plugin_ask_page_test.dart`

预期：编译不过，因为要测的东西还没有：`test/api_error_test.dart`、`test/offline_start_test.dart`、`test/plugin_ask_page_test.dart`

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/l10n/app_en.arb b/frontend/lib/l10n/app_en.arb
index 673cfe43..31aa4ffb 100644
--- a/frontend/lib/l10n/app_en.arb
+++ b/frontend/lib/l10n/app_en.arb
@@ -61,6 +61,8 @@
   "loginRetryInMinutes": " (try again in {minutes} min)",
   "loginRetryInHours": " (try again in {hours} h)",
   "loginRetryInHoursMinutes": " (try again in {hours} h {minutes} min)",
+  "offlineTitle": "Can't connect right now",
+  "offlineKept": "You're still signed in. Pick up where you left off once you're connected.",
   "loginGoRegister": "Create an account",
   "loginForgotPassword": "Forgot password?",
   "loginAgreementPrefix": "By logging in, you agree to our ",
diff --git a/frontend/lib/l10n/app_localizations.dart b/frontend/lib/l10n/app_localizations.dart
index 95e5f0a6..3cdfeb20 100644
--- a/frontend/lib/l10n/app_localizations.dart
+++ b/frontend/lib/l10n/app_localizations.dart
@@ -422,6 +422,18 @@ abstract class AppLocalizations {
   /// **'（约 {hours} 小时 {minutes} 分钟后可重试）'**
   String loginRetryInHoursMinutes(int hours, int minutes);
 
+  /// No description provided for @offlineTitle.
+  ///
+  /// In zh, this message translates to:
+  /// **'暂时连不上'**
+  String get offlineTitle;
+
+  /// No description provided for @offlineKept.
+  ///
+  /// In zh, this message translates to:
+  /// **'你的登录还在，连上以后接着用。'**
+  String get offlineKept;
+
   /// No description provided for @loginGoRegister.
   ///
   /// In zh, this message translates to:
diff --git a/frontend/lib/l10n/app_localizations_en.dart b/frontend/lib/l10n/app_localizations_en.dart
index ec16714f..84063625 100644
--- a/frontend/lib/l10n/app_localizations_en.dart
+++ b/frontend/lib/l10n/app_localizations_en.dart
@@ -184,6 +184,13 @@ class AppLocalizationsEn extends AppLocalizations {
     return ' (try again in $hours h $minutes min)';
   }
 
+  @override
+  String get offlineTitle => 'Can\'t connect right now';
+
+  @override
+  String get offlineKept =>
+      'You\'re still signed in. Pick up where you left off once you\'re connected.';
+
   @override
   String get loginGoRegister => 'Create an account';
 
diff --git a/frontend/lib/l10n/app_localizations_zh.dart b/frontend/lib/l10n/app_localizations_zh.dart
index c782108b..ce03b758 100644
--- a/frontend/lib/l10n/app_localizations_zh.dart
+++ b/frontend/lib/l10n/app_localizations_zh.dart
@@ -180,6 +180,12 @@ class AppLocalizationsZh extends AppLocalizations {
     return '（约 $hours 小时 $minutes 分钟后可重试）';
   }
 
+  @override
+  String get offlineTitle => '暂时连不上';
+
+  @override
+  String get offlineKept => '你的登录还在，连上以后接着用。';
+
   @override
   String get loginGoRegister => '注册新账号';
 
diff --git a/frontend/lib/l10n/app_zh.arb b/frontend/lib/l10n/app_zh.arb
index 4a68516d..13e7f67c 100644
--- a/frontend/lib/l10n/app_zh.arb
+++ b/frontend/lib/l10n/app_zh.arb
@@ -65,6 +65,8 @@
   "@loginRetryInHours": {"placeholders": {"hours": {"type": "int"}}},
   "loginRetryInHoursMinutes": "（约 {hours} 小时 {minutes} 分钟后可重试）",
   "@loginRetryInHoursMinutes": {"placeholders": {"hours": {"type": "int"}, "minutes": {"type": "int"}}},
+  "offlineTitle": "暂时连不上",
+  "offlineKept": "你的登录还在，连上以后接着用。",
   "loginGoRegister": "注册新账号",
   "loginForgotPassword": "忘记密码？",
   "loginAgreementPrefix": "登录即表示你已阅读并同意",
diff --git a/frontend/lib/main.dart b/frontend/lib/main.dart
index 0d1b11e8..1b80ffd9 100644
--- a/frontend/lib/main.dart
+++ b/frontend/lib/main.dart
@@ -23,6 +23,7 @@ import 'providers/language_provider.dart';
 import 'pages/login/login_page.dart';
 import 'pages/login/register_page.dart';
 import 'pages/login/forgot_password_page.dart';
+import 'pages/login/offline_page.dart';
 import 'pages/onboarding/onboarding_page.dart';
 import 'pages/chat/chat_page.dart';
 import 'pages/calendar/calendar_page.dart';
@@ -70,7 +71,7 @@ Future<void> main() async {
   await initReminders(container, TaskReminderScheduler.shared);
 
   // 用本地保存的 token 恢复登录态，路由守卫第一次判断时才有正确结果；
-  // token 已失效（过期、改密、旧的微信账号）时 checkAuth 会落到未登录，路由回到登录页
+  // token 已失效（过期、改密、旧的微信账号）时 checkAuth 会落到未登录，路由回到登录页；登录还在、只是没连上的到「连不上」页
   await container.read(authProvider.notifier).checkAuth();
   if (container.read(authProvider).isLoggedIn) {
     container.read(billingProvider.notifier).load();
@@ -129,9 +130,9 @@ class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBin
 
   @override
   Widget build(BuildContext context) {
-    // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销）时让路由重新判断一次；
-    // 否则要等下一次页面跳转，用户才会被带回登录页。
-    final authLoggedOut = ValueNotifier<int>(0);
+    // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销），或者从「连不上」变成有了结果时，
+    // 让路由重新判断一次；否则要等下一次页面跳转，用户才会被带走。
+    final authChanged = ValueNotifier<int>(0);
 
     // Pre-warm billing and legal version data as soon as user is logged in.
     ref.listen(authProvider, (prev, next) {
@@ -139,23 +140,25 @@ class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBin
         ref.read(billingProvider.notifier).load();
         ref.read(legalProvider.notifier).fetchVersion();
       }
-      if (!next.isLoggedIn && (prev?.isLoggedIn ?? false)) {
-        authLoggedOut.value++;
-      }
+      final signedOut = !next.isLoggedIn && (prev?.isLoggedIn ?? false);
+      if (signedOut || (prev?.offline == null) != (next.offline == null)) authChanged.value++;
     });
 
     final router = GoRouter(
-      refreshListenable: authLoggedOut,
+      refreshListenable: authChanged,
       initialLocation: widget.initialLocation,
       redirect: (context, state) async {
         final authState = ref.read(authProvider);
         final loc = state.uri.path;
         if (!authState.isLoggedIn) {
+          if (authState.offline != null) return loc == '/offline' ? null : '/offline';
           // 未登录也要能打开登录、注册、找回密码和两份协议
           const publicPaths = {'/login', '/register', '/forgot-password', '/legal/terms', '/legal/privacy'};
           return publicPaths.contains(loc) ? null : '/login';
         }
 
+        if (loc == '/offline') return '/chat'; // 连上了
+
         // Allow legal pages through without version check to avoid loops.
         if (loc.startsWith('/legal') || loc == '/onboarding') return null;
 
@@ -183,6 +186,10 @@ class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBin
           path: '/forgot-password',
           builder: (ctx, state) => const ForgotPasswordPage(),
         ),
+        GoRoute(
+          path: '/offline',
+          builder: (ctx, state) => const OfflinePage(),
+        ),
         GoRoute(
           path: '/onboarding',
           builder: (ctx, state) => const OnboardingPage(),
diff --git a/frontend/lib/pages/login/offline_page.dart b/frontend/lib/pages/login/offline_page.dart
new file mode 100644
index 00000000..6da84431
--- /dev/null
+++ b/frontend/lib/pages/login/offline_page.dart
@@ -0,0 +1,80 @@
+import 'package:flutter/material.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import '../../l10n/l10n_ext.dart';
+import '../../providers/auth_provider.dart';
+import '../../theme/app_theme.dart';
+import 'auth_widgets.dart';
+
+/// 打开 App 时没连上、登录还在：停在这里等，不让人以为被退出了。连上以后由路由守卫带走
+class OfflinePage extends ConsumerStatefulWidget {
+  const OfflinePage({super.key});
+
+  @override
+  ConsumerState<OfflinePage> createState() => _OfflinePageState();
+}
+
+class _OfflinePageState extends ConsumerState<OfflinePage> with WidgetsBindingObserver {
+  bool _connecting = false;
+
+  @override
+  void initState() {
+    super.initState();
+    WidgetsBinding.instance.addObserver(this);
+  }
+
+  @override
+  void dispose() {
+    WidgetsBinding.instance.removeObserver(this);
+    super.dispose();
+  }
+
+  // 多半是去开网络了。刚打开的那几秒还不通，所以多试几次；只是拉下控制中心关掉飞行模式的也算
+  @override
+  void didChangeAppLifecycleState(AppLifecycleState state) {
+    if (state == AppLifecycleState.resumed) _connect(tries: 5);
+  }
+
+  Future<void> _connect({int tries = 1}) async {
+    if (_connecting) return;
+    setState(() => _connecting = true);
+    for (var i = 0; i < tries; i++) {
+      if (i > 0) await Future<void>.delayed(const Duration(seconds: 2));
+      if (!mounted) return;
+      await ref.read(authProvider.notifier).checkAuth();
+      if (!mounted || ref.read(authProvider).offline == null) return; // 有结果了，马上换页，一直转着就行
+    }
+    setState(() => _connecting = false);
+  }
+
+  @override
+  Widget build(BuildContext context) {
+    final c = context.colors;
+    final l = context.l10n;
+    return AuthScaffold(
+      children: [
+        Icon(Icons.assistant, size: 72, color: c.primary),
+        const SizedBox(height: 16),
+        Text(l.offlineTitle, textAlign: TextAlign.center, style: AppText.title.copyWith(color: c.textPrimary)),
+        const SizedBox(height: 8),
+        Text(
+          ref.watch(authProvider.select((s) => s.offline)) ?? '',
+          textAlign: TextAlign.center,
+          style: AppText.body.copyWith(color: c.textSecondary),
+        ),
+        const SizedBox(height: 16),
+        Text(l.offlineKept, textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
+        const SizedBox(height: 24),
+        SizedBox(
+          height: 52,
+          child: ElevatedButton(
+            key: const Key('offline-retry'),
+            onPressed: _connecting ? null : _connect,
+            child: _connecting
+                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary))
+                : Text(l.commonRetry),
+          ),
+        ),
+      ],
+    );
+  }
+}
diff --git a/frontend/lib/providers/auth_provider.dart b/frontend/lib/providers/auth_provider.dart
index efd2a047..457280b0 100644
--- a/frontend/lib/providers/auth_provider.dart
+++ b/frontend/lib/providers/auth_provider.dart
@@ -1,4 +1,5 @@
 import 'dart:async';
+import 'package:flutter/foundation.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import '../l10n/app_language.dart';
 import '../models/user.dart';
@@ -14,18 +15,27 @@ class AuthState {
   final AppUser? user;
   final bool isLoading;
   final String? error;
+  final String? offline; // 本机的登录还在，只是没连上：为什么。停在「连不上」页
 
   // 只在登录失败时有值
   final bool mfaRequired;
   final int? retryAfterSeconds;
 
-  const AuthState({this.user, this.isLoading = false, this.error, this.mfaRequired = false, this.retryAfterSeconds});
+  const AuthState({
+    this.user,
+    this.isLoading = false,
+    this.error,
+    this.offline,
+    this.mfaRequired = false,
+    this.retryAfterSeconds,
+  });
 
   AuthState copyWith({AppUser? user, bool? isLoading, String? error}) =>
       AuthState(
         user: user ?? this.user,
         isLoading: isLoading ?? this.isLoading,
         error: error,
+        offline: offline,
       );
 
   bool get isLoggedIn => user != null;
@@ -43,10 +53,14 @@ class AuthNotifier extends StateNotifier<AuthState> {
 
   final _api = ApiService();
 
+  // 没改成下次打开再改，不算没登录上
   Future<void> _syncTimezoneIfNeeded(AppUser user) async {
     final deviceTz = await deviceTimezone();
-    if (deviceTz != user.timezone) {
+    if (deviceTz == user.timezone) return;
+    try {
       await _api.updateSettings({'timezone': deviceTz});
+    } catch (e) {
+      debugPrint('更新时区失败: $e');
     }
   }
 
@@ -62,9 +76,9 @@ class AuthNotifier extends StateNotifier<AuthState> {
         TestMode.active = false;
         state = const AuthState();
       }
-    } catch (_) {
+    } catch (e) {
       TestMode.active = false;
-      state = const AuthState();
+      state = AuthState(offline: await _api.stillSignedIn(e) ? failureReasonOf(e) : null);
     }
   }
 
diff --git a/frontend/lib/providers/calendar_provider.dart b/frontend/lib/providers/calendar_provider.dart
index dab302e7..d9e1ef3a 100644
--- a/frontend/lib/providers/calendar_provider.dart
+++ b/frontend/lib/providers/calendar_provider.dart
@@ -109,7 +109,7 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
     } catch (e) {
       debugPrint('取 $day 的任务失败: $e');
       if (_outdated(day, turn) || day != _dateToStr(state.selectedDate) || (quiet && state.selectedDateLoaded)) return;
-      state = state.copyWith(error: errorMessageOf(e));
+      state = state.copyWith(error: failureReasonOf(e));
     }
   }
 
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index 04b51dcc..e727ea7a 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -1,4 +1,3 @@
-import 'package:dio/dio.dart';
 import 'package:flutter/foundation.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import '../l10n/app_language.dart';
@@ -108,7 +107,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
     try {
       await _loadLatest();
     } catch (e) {
-      if (mounted) state = state.copyWith(loadError: _reasonOf(e));
+      if (mounted) state = state.copyWith(loadError: failureReasonOf(e));
     } finally {
       if (mounted) state = state.copyWith(isLoading: false);
     }
@@ -148,7 +147,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
         clearLoadError: true,
       );
     } catch (e) {
-      if (mounted) state = state.copyWith(loadError: _reasonOf(e));
+      if (mounted) state = state.copyWith(loadError: failureReasonOf(e));
     } finally {
       if (mounted) state = state.copyWith(isLoading: false);
     }
@@ -197,15 +196,11 @@ class ChatNotifier extends StateNotifier<ChatState> {
         }
       }
     } catch (e) {
-      ended ??= _end(text, reset: reset, error: _reasonOf(e));
+      ended ??= _end(text, reset: reset, error: failureReasonOf(e));
     }
     await (ended ?? _end(text, reset: reset, error: currentL10n().errorNetwork)); // 断在半路，没有说回完了
   }
 
-  /// 服务端答复了的用它的说明；没有答复的（没网、超时、读到一半断了，抛的是系统自己的英文错误）都是网络的事
-  String _reasonOf(Object error) =>
-      error is DioException && error.response != null ? errorMessageOf(error) : currentL10n().errorNetwork;
-
   /// 一句话有了结果
   Future<void> _end(String text, {required bool reset, bool finished = false, String? error, String? errorCode}) async {
     if (!mounted) return; // 换了账户：别再替原来的聊天去取新账户的
diff --git a/frontend/lib/services/analytics/usage_events.dart b/frontend/lib/services/analytics/usage_events.dart
index 6fde6f86..d002af4b 100644
--- a/frontend/lib/services/analytics/usage_events.dart
+++ b/frontend/lib/services/analytics/usage_events.dart
@@ -91,7 +91,8 @@ enum UsageEvent {
       };
 }
 
-/// 能记的页面模板（两端路由的并集）。加新路由要同时加进后端清单的 pages
+/// 能记的页面模板（两端路由的并集）。加新路由要同时加进后端清单的 pages。
+/// 没有 /offline：停在那一页时还没登录上，本来就不记
 const usagePages = {
   '/', '/login', '/register', '/forgot-password', '/onboarding', '/chat', '/calendar', '/settings', //
   '/billing', '/task/:id', '/review', '/about', '/feedback', '/legal/terms', '/legal/privacy', '/legal/reconfirm',
diff --git a/frontend/lib/services/api_error.dart b/frontend/lib/services/api_error.dart
index 8fef0c73..ed57eec6 100644
--- a/frontend/lib/services/api_error.dart
+++ b/frontend/lib/services/api_error.dart
@@ -11,6 +11,8 @@ String errorMessageOf(Object error, {String? fallback}) {
       if (message is String && message.isNotEmpty) {
         // @nestjs/throttler 的默认英文提示
         if (message.contains('ThrottlerException')) return l.errorThrottled;
+        // Nest 出错时自己的英文，不是写给用户看的
+        if (message == 'Internal server error') return fallback ?? l.errorGeneric;
         return message;
       }
       // class-validator 的校验错误是英文数组，对用户没有意义
@@ -29,6 +31,13 @@ String errorMessageOf(Object error, {String? fallback}) {
   return fallback ?? l.errorGeneric;
 }
 
+/// 没连上、没办成的原因。服务端答复了的用它的说明；没有答复的（没网、超时、读到一半断了，抛的是系统自己的英文错误）
+/// 都是网络的事，401 也是：登录还在，是续期的时候没连上登录服务
+String failureReasonOf(Object error) =>
+    error is DioException && error.response != null && error.response!.statusCode != 401
+        ? errorMessageOf(error)
+        : currentL10n().errorNetwork;
+
 // 429 时后端会带上还需要等待的秒数
 int? retryAfterSecondsOf(Object error) {
   if (error is DioException && error.response?.statusCode == 429) {
diff --git a/frontend/lib/services/api_service.dart b/frontend/lib/services/api_service.dart
index 29cb78a5..d514daba 100644
--- a/frontend/lib/services/api_service.dart
+++ b/frontend/lib/services/api_service.dart
@@ -208,6 +208,19 @@ class ApiService implements BillingApi {
     return token != null;
   }
 
+  /// 取资料失败以后，本机的登录还算数吗。登录服务说失效的，续期时已经清掉了；续上了服务端还是不认的，要重新登录
+  Future<bool> stillSignedIn(Object error) async {
+    final refused = error is DioException &&
+        error.response?.statusCode == 401 &&
+        error.requestOptions.extra['retried'] == true;
+    if (refused) return false;
+    try {
+      return await _storage.read(key: 'refresh_token') != null;
+    } catch (_) {
+      return false; // 手机里存的读不出来，只能重新登录
+    }
+  }
+
   // ---- Auth ----
 
   // purpose: 'register' | 'reset_password'；返回多少秒后才能再次发送
diff --git a/frontend/lib/widgets/pending_task_opener.dart b/frontend/lib/widgets/pending_task_opener.dart
index 03b57f7e..227a87a4 100644
--- a/frontend/lib/widgets/pending_task_opener.dart
+++ b/frontend/lib/widgets/pending_task_opener.dart
@@ -16,7 +16,7 @@ class PendingTaskOpener extends ConsumerStatefulWidget {
 }
 
 class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
-  static const _waiting = {'/login', '/register', '/forgot-password', '/onboarding', '/legal/reconfirm'};
+  static const _waiting = {'/login', '/register', '/forgot-password', '/offline', '/onboarding', '/legal/reconfirm'};
 
   GoRouterDelegate get _pages => widget.router.routerDelegate;
 
@@ -40,7 +40,7 @@ class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
     super.dispose();
   }
 
-  /// 刚跳过去的那条，和它的那一页。跳的时候可能被拦到登录页、重新同意协议的页面，那就放回去，过了再打开
+  /// 刚跳过去的那条，和它的那一页。跳的时候可能被拦到登录页、连不上页、重新同意协议的页面，那就放回去，过了再打开
   ({String payload, String page})? _opened;
 
   void _open() {
```

应用以后跑一次 `flutter gen-l10n`，生成的三个文件应该没有变化（diff 里已经带上）。

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1619 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "没连上网时打开 App，停在「连不上」页，不当成退出登录"
```

### Task 8：设置没存上时说明原因（tasks.md 3.2）

**文件：**
- 新建：`frontend/test/settings_save_failure_test.dart`
- 修改：`frontend/lib/pages/settings/settings_page.dart`
- 修改：`frontend/lib/providers/auth_provider.dart`
- 修改：`frontend/test/language_provider_test.dart`
- 修改：`frontend/test/profile_names_model_test.dart`

**接口：**
- 用到：任务 7 的 `failureReasonOf`。
- 产出：`AuthNotifier.updateSettings(settings)` 只有没存上才抛错；存过设置以后，更早发出的 `refreshProfile` 晚到就不用。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/language_provider_test.dart b/frontend/test/language_provider_test.dart
index 2cab61ed..cc469fad 100644
--- a/frontend/test/language_provider_test.dart
+++ b/frontend/test/language_provider_test.dart
@@ -302,7 +302,7 @@ void main() {
       http.statusOf = (_) => 500;
       await container.read(languageProvider.notifier).choose('en');
       http.statusOf = (o) => o.method == 'GET' ? 500 : 200;
-      await expectLater(auth.updateSettings({'voiceReplyEnabled': false}), throwsA(anything));
+      await auth.updateSettings({'voiceReplyEnabled': false});
       expect(auth.state.user!.voiceReplyEnabled, isFalse);
       expect(auth.state.user!.languageRev, 2);
       expect(container.read(languageProvider).code, 'en');
diff --git a/frontend/test/profile_names_model_test.dart b/frontend/test/profile_names_model_test.dart
index 64f943c1..5d97a3ed 100644
--- a/frontend/test/profile_names_model_test.dart
+++ b/frontend/test/profile_names_model_test.dart
@@ -48,7 +48,7 @@ void main() {
     ApiService().init(httpClientAdapter: http);
     final auth = _Auth(AppUser.fromJson({..._json, 'assistantName': '阿福'}));
 
-    await expectLater(auth.updateSettings({'nickname': '小红'}), throwsA(anything));
+    await auth.updateSettings({'nickname': '小红'});
 
     expect(auth.state.user!.nickname, '小红');
     expect(auth.state.user!.assistantName, '阿福');
diff --git a/frontend/test/settings_save_failure_test.dart b/frontend/test/settings_save_failure_test.dart
new file mode 100644
index 00000000..0bb45ba0
--- /dev/null
+++ b/frontend/test/settings_save_failure_test.dart
@@ -0,0 +1,237 @@
+import 'dart:async';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:mysecretary/models/user.dart';
+import 'package:mysecretary/pages/settings/settings_page.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/billing_provider.dart';
+import 'package:mysecretary/providers/task_reminder_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/theme/app_theme.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'support/billing_fakes.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/reminder_fakes.dart';
+
+const _noNetwork = '网络连接失败，请检查网络后重试';
+
+class _Auth extends AuthNotifier {
+  _Auth(AppUser user) : super(onSignedOut: () async {}) {
+    state = AuthState(user: user);
+  }
+}
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+
+  // 六个时间都不是默认值：别的设置改了以后，它们不能变回默认的
+  const times = {
+    '晨间问候': ('morningGreetingTime', '06:10:00'),
+    '晚间总结': ('nightSummaryTime', '22:20:00'),
+    '睡眠开始': ('sleepStartTime', '23:30:00'),
+    '睡眠结束': ('sleepEndTime', '05:40:00'),
+    '工作开始': ('workStartTime', '09:50:00'),
+    '工作结束': ('workEndTime', '19:05:00'),
+  };
+
+  late FakeHttp http;
+  late Map<String, dynamic> server; // 服务端存着的资料
+  late bool Function(RequestOptions) down; // 哪些请求发不出去
+  late _Auth auth;
+
+  setUp(() {
+    SharedPreferences.setMockInitialValues({});
+    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
+    server = {
+      'id': '1', 'nickname': '小明', 'timezone': 'Asia/Shanghai', 'voiceReplyEnabled': true,
+      for (final (field, value) in times.values) field: value,
+    };
+    down = (_) => false;
+    http = FakeHttp()
+      ..beforeFetch = ((o) async {
+        if (down(o)) throw DioException.connectionError(requestOptions: o, reason: '断网了');
+      })
+      ..bodyOf = (o) {
+        if (o.path == '/users/me/settings') {
+          server.addAll((o.data as Map).cast());
+          return {'success': true, 'user': server};
+        }
+        return switch (o.path) { '/users/me' => server, '/plugins' => <Object>[], _ => {'success': true} };
+      };
+    auth = _Auth(AppUser.fromJson(server));
+    ApiService().init(httpClientAdapter: http, onSessionExpired: () => auth.sessionExpired());
+  });
+
+  Future<void> open(WidgetTester tester) async {
+    tester.view.physicalSize = const Size(800, 3200);
+    tester.view.devicePixelRatio = 1.0;
+    tester.platformDispatcher.alwaysUse24HourFormatTestValue = true;
+    addTearDown(tester.view.reset);
+    addTearDown(tester.platformDispatcher.clearAlwaysUse24HourTestValue);
+    await tester.pumpWidget(ProviderScope(
+      overrides: [
+        authProvider.overrideWith((_) => auth),
+        billingApiProvider.overrideWithValue(FakeBillingApi()),
+        taskReminderSchedulerProvider.overrideWithValue(makeScheduler(FakeReminderPlatform())),
+      ],
+      child: testMaterialApp(theme: AppTheme.light, home: const SettingsPage()),
+    ));
+    await tester.pumpAndSettle();
+  }
+
+  Finder row(String title) => find.ancestor(of: find.text(title), matching: find.byType(ListTile));
+  bool shows(String title, String value) => find.descendant(of: row(title), matching: find.text(value)).evaluate().length == 1;
+
+  // 点那一行右边的时间，改成 08:30
+  Future<void> pick(WidgetTester tester, String title, String from) async {
+    await tester.tap(find.descendant(of: row(title), matching: find.text(from)));
+    await tester.pumpAndSettle();
+    await tester.tap(find.byIcon(Icons.keyboard_outlined));
+    await tester.pumpAndSettle();
+    final fields = find.descendant(of: find.byType(TimePickerDialog), matching: find.byType(TextField));
+    await tester.enterText(fields.first, '08');
+    await tester.enterText(fields.last, '30');
+    final am = find.text('上午'); // 十二小时制的，原来是下午的要换成上午
+    if (am.evaluate().isNotEmpty) await tester.tap(am);
+    await tester.tap(find.text('确定'));
+    await tester.pumpAndSettle();
+  }
+
+  Future<void> snackGone(WidgetTester tester) async {
+    await tester.pump(const Duration(seconds: 5));
+    await tester.pumpAndSettle();
+    expect(find.byType(SnackBar), findsNothing);
+  }
+
+  group('Scenario 没网时改', () {
+    for (final MapEntry(key: title, value: (field, value)) in times.entries) {
+      testWidgets('$title：说明原因，还是原来的时间', (tester) async {
+        await open(tester);
+        down = (_) => true;
+        await pick(tester, title, value.substring(0, 5));
+        expect(find.text(_noNetwork), findsOneWidget);
+        expect(shows(title, value.substring(0, 5)), isTrue);
+        expect(server[field], value);
+        await snackGone(tester);
+      });
+    }
+
+    testWidgets('语音播报：说明原因，开关不动', (tester) async {
+      await open(tester);
+      down = (_) => true;
+      final tile = find.widgetWithText(SwitchListTile, '语音播报');
+      await tester.tap(tile);
+      await tester.pumpAndSettle();
+      expect(find.text(_noNetwork), findsOneWidget);
+      expect(tester.widget<SwitchListTile>(tile).value, isTrue);
+      await snackGone(tester);
+    });
+  });
+
+  testWidgets('存上了：换成新的，没有提示；别的时间不动', (tester) async {
+    await open(tester);
+    await pick(tester, '晨间问候', '06:10');
+    expect([shows('晨间问候', '08:30'), shows('工作结束', '19:05'), find.byType(SnackBar).evaluate().length], [true, true, 0]);
+  });
+
+  for (final changed in ['晨间问候', '工作结束']) {
+    testWidgets('Scenario 存上以后断了网：$changed是新的时间，没有提示；别的时间也没变回默认的', (tester) async {
+      await open(tester);
+      down = (o) => o.path == '/users/me'; // 存上了，再取资料时断的
+      await pick(tester, changed, times[changed]!.$2.substring(0, 5));
+      expect(find.byType(SnackBar), findsNothing);
+      for (final MapEntry(key: title, value: (_, value)) in times.entries) {
+        expect(shows(title, title == changed ? '08:30' : value.substring(0, 5)), isTrue, reason: title);
+      }
+      expect(find.text('小明'), findsOneWidget);
+    });
+  }
+
+  testWidgets('存上以后断了网：关掉的语音播报，改别的设置时不会又打开', (tester) async {
+    server['voiceReplyEnabled'] = false;
+    auth = _Auth(AppUser.fromJson(server));
+    await open(tester);
+    down = (o) => o.path == '/users/me';
+    await pick(tester, '工作开始', '09:50');
+    expect(tester.widget<SwitchListTile>(find.widgetWithText(SwitchListTile, '语音播报')).value, isFalse);
+  });
+
+  testWidgets('服务端说明了原因的用它的；登录要续期、没续上的算网络的事', (tester) async {
+    await open(tester);
+    final others = http.bodyOf!;
+    http
+      ..statusOf = ((o) => o.path == '/users/me/settings' ? 400 : 200)
+      ..bodyOf = (o) => o.path == '/users/me/settings' ? {'message': '时间格式不对'} : others(o);
+    await pick(tester, '工作开始', '09:50');
+    expect(find.text('时间格式不对'), findsOneWidget);
+    await snackGone(tester);
+
+    http.statusOf = (o) => switch (o.path) { '/users/me/settings' => 401, '/auth/refresh' => 503, _ => 200 };
+    await pick(tester, '工作开始', '09:50');
+    expect(find.text(_noNetwork), findsOneWidget);
+    await snackGone(tester);
+  });
+
+  testWidgets('没网时连着改几个：只留最后一条提示，不排着队一条条出', (tester) async {
+    await open(tester);
+    down = (_) => true;
+    final tile = find.widgetWithText(SwitchListTile, '语音播报');
+    for (var i = 0; i < 4; i++) {
+      await tester.tap(tile);
+      await tester.pumpAndSettle();
+    }
+    expect(find.text(_noNetwork), findsOneWidget);
+    await snackGone(tester);
+  });
+
+  testWidgets('存的时候才发现登录失效了：马上去登录页，不再说网络的事', (tester) async {
+    await open(tester);
+    http.statusOf = (o) => switch (o.path) { '/users/me/settings' || '/auth/refresh' => 401, _ => 200 };
+    await pick(tester, '工作开始', '09:50');
+    // ignore: invalid_use_of_protected_member
+    expect(auth.state.isLoggedIn, isFalse);
+    // 提示条是整个 App 的，会跟到登录页去
+    Navigator.of(tester.element(find.byType(SettingsPage)))
+        .pushReplacement(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('登录页'))));
+    await tester.pumpAndSettle();
+    expect([find.text('登录页').evaluate().length, find.byType(SnackBar).evaluate().length], [1, 0]);
+  });
+
+  group('资料晚到', () {
+    // ignore: invalid_use_of_protected_member
+    AppUser user() => auth.state.user!;
+
+    test('改之前就在取的资料，改完才到：是旧的，不盖掉刚存上的', () async {
+      final slow = Completer<void>();
+      final old = {...server};
+      final others = http.bodyOf!;
+      var asked = 0;
+      http
+        ..beforeFetch = ((o) async {
+          if (o.path != '/users/me') return;
+          // 第一次是改之前去取的，很慢；第二次是存完以后去取的，正好断网
+          if (++asked > 1) throw DioException.connectionError(requestOptions: o, reason: '断网了');
+          await slow.future;
+        })
+        ..bodyOf = (o) => o.path == '/users/me' ? old : others(o);
+      final refreshing = auth.refreshProfile();
+      await pumpEventQueue();
+      final saving = auth.updateSettings({'morningGreetingTime': '08:30'});
+      await pumpEventQueue();
+      slow.complete();
+      await Future.wait([refreshing, saving]);
+      expect(asked, 2);
+      expect([user().morningGreetingTime, user().workEndTime], ['08:30', '19:05:00']);
+    });
+
+    test('没有改过东西的：取到就用', () async {
+      server['nickname'] = '在电脑上改的';
+      await auth.refreshProfile();
+      expect(user().nickname, '在电脑上改的');
+    });
+  });
+}
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/language_provider_test.dart test/profile_names_model_test.dart test/settings_save_failure_test.dart`

预期：16 条失败，都因为还没有这个功能：

- profile_names_model_test.dart：updateSettings 预填用户时不丢 assistantName（即使随后刷新失败）
- language_provider_test.dart：接上登录状态 改别的设置时手里的资料还是旧语言：不盖掉断网时选的语言
- settings_save_failure_test.dart：Scenario 没网时改 晨间问候：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 晚间总结：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 睡眠开始：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 睡眠结束：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 工作开始：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 工作结束：说明原因，还是原来的时间
- settings_save_failure_test.dart：Scenario 没网时改 语音播报：说明原因，开关不动
- settings_save_failure_test.dart：Scenario 存上以后断了网：晨间问候是新的时间，没有提示；别的时间也没变回默认的
- settings_save_failure_test.dart：Scenario 存上以后断了网：工作结束是新的时间，没有提示；别的时间也没变回默认的
- settings_save_failure_test.dart：存上以后断了网：关掉的语音播报，改别的设置时不会又打开
- settings_save_failure_test.dart：服务端说明了原因的用它的；登录要续期、没续上的算网络的事
- settings_save_failure_test.dart：没网时连着改几个：只留最后一条提示，不排着队一条条出
- settings_save_failure_test.dart：存的时候才发现登录失效了：马上去登录页，不再说网络的事
- settings_save_failure_test.dart：资料晚到 改之前就在取的资料，改完才到：是旧的，不盖掉刚存上的

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/settings/settings_page.dart b/frontend/lib/pages/settings/settings_page.dart
index 2b070b3c..75e95af7 100644
--- a/frontend/lib/pages/settings/settings_page.dart
+++ b/frontend/lib/pages/settings/settings_page.dart
@@ -199,7 +199,7 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
                       title: l.settingsVoiceReply,
                       subtitle: l.settingsVoiceReplyHint,
                       value: user.voiceReplyEnabled,
-                      onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'voiceReplyEnabled': v}),
+                      onChanged: (v) => _save({'voiceReplyEnabled': v}),
                     ),
                     _buildNavTile(icon: Icons.psychology_alt_rounded,
                         title: l.settingsHabit, subtitle: l.settingsHabitHint,
@@ -221,22 +221,22 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
                   _buildSection(context, l.settingsSectionTime, [
                     _buildTimeTile(context, icon: Icons.wb_sunny_rounded,
                         title: l.settingsMorningGreeting, value: user.morningGreetingTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'morningGreetingTime': v})),
+                        onChanged: (v) => _save({'morningGreetingTime': v})),
                     _buildTimeTile(context, icon: Icons.nights_stay_rounded,
                         title: l.settingsNightSummary, value: user.nightSummaryTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'nightSummaryTime': v})),
+                        onChanged: (v) => _save({'nightSummaryTime': v})),
                     _buildTimeTile(context, icon: Icons.bedtime_rounded,
                         title: l.settingsSleepStart, value: user.sleepStartTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepStartTime': v})),
+                        onChanged: (v) => _save({'sleepStartTime': v})),
                     _buildTimeTile(context, icon: Icons.alarm_rounded,
                         title: l.settingsSleepEnd, value: user.sleepEndTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'sleepEndTime': v})),
+                        onChanged: (v) => _save({'sleepEndTime': v})),
                     _buildTimeTile(context, icon: Icons.work_rounded,
                         title: l.settingsWorkStart, value: user.workStartTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workStartTime': v})),
+                        onChanged: (v) => _save({'workStartTime': v})),
                     _buildTimeTile(context, icon: Icons.work_off_rounded,
                         title: l.settingsWorkEnd, value: user.workEndTime,
-                        onChanged: (v) => ref.read(authProvider.notifier).updateSettings({'workEndTime': v})),
+                        onChanged: (v) => _save({'workEndTime': v})),
                   ]),
                   const SizedBox(height: 12),
 
@@ -258,7 +258,7 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
                         title: l.settingsUsageStats,
                         subtitle: l.settingsUsageStatsHint,
                         value: user.usageStats,
-                        onChanged: _setUsageStats,
+                        onChanged: (v) => _save({'usageStats': v}),
                       ),
                     ],
                   ]),
@@ -391,11 +391,13 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
     );
   }
 
-  Future<void> _setUsageStats(bool on) async {
+  // 没存上的说明原因，页面上还是原来的
+  Future<void> _save(Map<String, dynamic> settings) async {
     try {
-      await ref.read(authProvider.notifier).updateSettings({'usageStats': on});
+      await ref.read(authProvider.notifier).updateSettings(settings);
     } catch (e) {
-      if (mounted) _snack(errorMessageOf(e));
+      // 登录失效了的马上去登录页，不用再说
+      if (mounted && ref.read(authProvider).isLoggedIn) _snack(failureReasonOf(e));
     }
   }
 
@@ -594,7 +596,9 @@ class _SettingsPageState extends ConsumerState<SettingsPage> with WidgetsBinding
   }
 
   void _snack(String text) {
-    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
+    ScaffoldMessenger.of(context)
+      ..hideCurrentSnackBar()
+      ..showSnackBar(SnackBar(content: Text(text)));
   }
 
   Future<void> _switchToTest() async {
diff --git a/frontend/lib/providers/auth_provider.dart b/frontend/lib/providers/auth_provider.dart
index 457280b0..6e0c6dbe 100644
--- a/frontend/lib/providers/auth_provider.dart
+++ b/frontend/lib/providers/auth_provider.dart
@@ -189,6 +189,7 @@ class AuthNotifier extends StateNotifier<AuthState> {
   // 写成功的次数：用来认出「写之前发出、写之后才到」的资料响应
   int _assistantSaves = 0;
   int _userSaves = 0;
+  int _settingsSaves = 0;
 
   Future<AppUser> _fetchMe() async {
     final assistantSaves = _assistantSaves;
@@ -212,21 +213,25 @@ class AuthNotifier extends StateNotifier<AuthState> {
   // 尽力而为地重新取资料；失败就保留现有的
   Future<void> refreshProfile() async {
     final before = state.user?.id;
+    final saves = _settingsSaves;
     try {
       final user = await _fetchMe();
-      // 请求途中退出或换了账户：这份资料已经过时
-      if (state.user?.id != before) return;
+      // 请求途中退出或换了账户、存过设置：这份资料已经过时
+      if (state.user?.id != before || _settingsSaves != saves) return;
       TestMode.active = user.isTestAccount;
       state = state.copyWith(user: user);
     } catch (_) {}
   }
 
+  /// 没存上才抛错。存上了、随后没取到新资料的不算
   Future<void> updateSettings(Map<String, dynamic> settings) async {
     final before = state.user?.id;
     final saved = await _api.updateSettings(settings);
     // 请求途中退出或换了账户：这次的结果不能拼到别的账户上
     if (state.user != null && state.user!.id == before) {
+      _settingsSaves++;
       final language = settings['accountLanguage'];
+      // 一项都不能漏，漏了的会变回默认值
       final merged = AppUser.fromJson({
         ...state.user!.id.isNotEmpty ? {'id': state.user!.id} : {},
         'nickname': state.user!.nickname,
@@ -238,6 +243,13 @@ class AuthNotifier extends StateNotifier<AuthState> {
         'canUseTestAccount': state.user!.canUseTestAccount,
         'needsOnboarding': state.user!.needsOnboarding,
         'usageStats': state.user!.usageStats,
+        'voiceReplyEnabled': state.user!.voiceReplyEnabled,
+        'morningGreetingTime': state.user!.morningGreetingTime,
+        'nightSummaryTime': state.user!.nightSummaryTime,
+        'sleepStartTime': state.user!.sleepStartTime,
+        'sleepEndTime': state.user!.sleepEndTime,
+        'workStartTime': state.user!.workStartTime,
+        'workEndTime': state.user!.workEndTime,
         'timezone': state.user!.timezone,
         'language': state.user!.language,
         'languageRev': state.user!.languageRev,
@@ -248,10 +260,7 @@ class AuthNotifier extends StateNotifier<AuthState> {
       });
       // 改别的设置时拼出来的资料不算重新取到，免得语言被旧值盖回去
       state = state.copyWith(user: language != null ? merged : merged.copyWith(fetched: state.user!.fetched));
-      // 刷新用户信息
-      final user = await _fetchMe();
-      if (state.user?.id != before) return;
-      state = state.copyWith(user: user);
+      await refreshProfile();
     }
   }
 }
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1635 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "改设置没存上时说明原因，别的设置不再变回默认值"
```

### Task 9：「更多设置」里换掉又换回来（tasks.md 3.3）

**文件：**
- 修改：`frontend/lib/pages/plugins/widgets/builder/builder_controller.dart`
- 修改：`frontend/test/plugin_builder_page_test.dart`

**接口：**
- 只改 `BuilderController.back()`，和网页 `web/src/builder/state.ts` 的 `back` 一样。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/plugin_builder_page_test.dart b/frontend/test/plugin_builder_page_test.dart
index 4121ed09..d39e0bdc 100644
--- a/frontend/test/plugin_builder_page_test.dart
+++ b/frontend/test/plugin_builder_page_test.dart
@@ -7,6 +7,8 @@ import 'package:mysecretary/models/plugin.dart';
 import 'package:mysecretary/models/recipe_draft.dart';
 import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
+import 'package:mysecretary/pages/plugins/widgets/builder/builder_controller.dart';
+import 'package:mysecretary/pages/plugins/widgets/builder/builder_flow.dart';
 import 'package:mysecretary/pages/plugins/widgets/builder/color_dots.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_icon_view.dart';
 import 'package:mysecretary/providers/language_provider.dart';
@@ -1474,6 +1476,26 @@ void main() {
       expect(saved['record'], isNotNull);
     });
 
+    testWidgets('混着搭、点了「改好了」，回来又改回原样：返回到最后一步，不会掉回「选用途」', (tester) async {
+      await open(tester);
+      await tapText(tester, 'AI 每天现写');
+      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句提醒喝水的话');
+      await tester.pumpAndSettle();
+      await tapText(tester, '改好了');
+      await tapText(tester, '上一步');
+      await tapText(tester, '昨天和这周的数');
+      await tester.binding.handlePopRoute();
+      await tester.pumpAndSettle();
+      expect(find.text('建好以后是这样'), findsOneWidget);
+      expect(find.text('6/6'), findsOneWidget);
+      await tapText(tester, '上一步');
+      expect(find.text('5/6'), findsOneWidget);
+      for (var i = 0; i < 3; i++) {
+        await tapText(tester, '上一步');
+      }
+      expect(textOf(tester, '名字'), '喝水记录');
+    });
+
     testWidgets('混着搭之后又改回来：又认得出是记东西', (tester) async {
       await open(tester);
       await tapText(tester, '不给');
@@ -1743,6 +1765,62 @@ void main() {
       expect(find.text('OPEN'), findsOneWidget);
     });
 
+    testWidgets('Scenario 编辑时换掉卡片又换回来：返回到最后一步，再上一步是「要不要到点提醒」', (tester) async {
+      final http = await open(tester, packageOf(PurposeKind.log));
+      for (var i = 0; i < 4; i++) {
+        await tapText(tester, '下一步');
+      }
+      await tapText(tester, '更多设置');
+      await tapText(tester, 'AI 每天现写');
+      await tester.enterText(find.byKey(const ValueKey('input-request')), '写一句提醒喝水的话');
+      await tester.pumpAndSettle();
+      await tapText(tester, '改好了');
+      await tapText(tester, '上一步');
+      await tapText(tester, '不给');
+      await tester.binding.handlePopRoute();
+      await tester.pumpAndSettle();
+      expect(tester.takeException(), isNull);
+      expect(find.text('建好以后是这样'), findsOneWidget);
+      await tapText(tester, '上一步');
+      expect(find.text('要不要到点提醒你？'), findsOneWidget);
+      await tapText(tester, '下一步');
+      await tapText(tester, '保存');
+      expect(sentOf(http).containsKey('daily'), isFalse); // 「不给」就是没有这一项
+      expect(sentOf(http)['name'], '喝水记录');
+    });
+
+    test('每一类编辑时都一样：换掉又换回来，返回到最后一步，一直往回是打开时的那一步', () {
+      for (final kind in PurposeKind.values) {
+        final draft = builderInfo().purposes.firstWhere((p) => p.kind == kind).examples.first.draft;
+        final edit = BuilderController.edit(builderInfo(), 'zh', 'u-1', draft.copy(), hasRecords: false);
+        final entry = edit.step;
+        while (edit.step != BuilderStep.result) {
+          edit.next();
+        }
+        final (daily, prompt, page) = (edit.draft.daily, edit.draft.dailyPrompt, edit.draft.page);
+        edit
+          ..openMore()
+          ..edit((d) => d
+            ..daily = daily == RecipeDailySource.model ? RecipeDailySource.recordsSummary : RecipeDailySource.model
+            ..dailyPrompt = '写一句')
+          ..next()
+          ..back();
+        expect(edit.step, BuilderStep.more, reason: '$kind');
+        edit
+          ..edit((d) => d
+            ..daily = daily
+            ..dailyPrompt = prompt
+            ..page = page)
+          ..back();
+        expect(edit.step, BuilderStep.result, reason: '$kind');
+        for (var i = 0; i < 6 && !edit.atEntry; i++) {
+          edit.back();
+        }
+        expect(edit.step, entry, reason: '$kind');
+        edit.dispose();
+      }
+    });
+
     testWidgets('Scenario 混着搭过的插件：直接打开更多设置，内容都在；返回就离开', (tester) async {
       await open(tester, packageOf(PurposeKind.log, change: {'daily': {'source': 'model', 'prompt': '写一句提醒喝水的话'}}));
       expect(find.text('更多设置'), findsOneWidget);
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/plugin_builder_page_test.dart`

预期：3 条失败，都因为还没有这个功能：

- 更多设置 混着搭、点了「改好了」，回来又改回原样：返回到最后一步，不会掉回「选用途」
- 编辑 Scenario 编辑时换掉卡片又换回来：返回到最后一步，再上一步是「要不要到点提醒」
- 编辑 每一类编辑时都一样：换掉又换回来，返回到最后一步，一直往回是打开时的那一步

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/lib/pages/plugins/widgets/builder/builder_controller.dart b/frontend/lib/pages/plugins/widgets/builder/builder_controller.dart
index a06b3e04..7928e183 100644
--- a/frontend/lib/pages/plugins/widgets/builder/builder_controller.dart
+++ b/frontend/lib/pages/plugins/widgets/builder/builder_controller.dart
@@ -283,8 +283,9 @@ class BuilderController extends ChangeNotifier {
 
   void back() {
     if (_saving) return;
-    if (_detour) return _go(BuilderStep.result);
     final i = _steps.indexOf(_step!);
+    // i 小于 0：在"更多设置"里混着搭过、又改回来，这一类的几步里没有"更多设置"。也回最后一步
+    if (_detour || i < 0) return _go(BuilderStep.result);
     _go(i > 0 ? _steps[i - 1] : null);
   }
 
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1638 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "更多设置里换掉又换回来，返回到最后一步"
```

### Task 10：从后台切回来就是最新的（tasks.md 4.1）

**文件：**
- 新建：`frontend/lib/providers/app_return_provider.dart`
- 新建：`frontend/test/app_return_test.dart`
- 修改：`frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt`
- 修改：`frontend/lib/main.dart`
- 修改：`frontend/lib/pages/calendar/calendar_page.dart`
- 修改：`frontend/lib/pages/calendar/task_detail_page.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`
- 修改：`frontend/lib/pages/chat/greetings.dart`
- 修改：`frontend/lib/pages/onboarding/onboarding_page.dart`
- 修改：`frontend/lib/pages/plugins/plugin_ask_page.dart`
- 修改：`frontend/lib/providers/auth_provider.dart`
- 修改：`frontend/lib/providers/calendar_provider.dart`
- 修改：`frontend/lib/providers/chat_provider.dart`
- 修改：`frontend/lib/services/api_service.dart`
- 修改：`frontend/lib/services/calendar_permission.dart`
- 修改：`frontend/lib/services/calendar_service.dart`
- 修改：`frontend/test/api_service_chat_test.dart`
- 修改：`frontend/test/avatar_sync_test.dart`
- 修改：`frontend/test/calendar_load_state_test.dart`
- 修改：`frontend/test/calendar_page_state_test.dart`
- 修改：`frontend/test/calendar_permission_test.dart`
- 修改：`frontend/test/calendar_service_test.dart`
- 修改：`frontend/test/chat_greetings_test.dart`
- 修改：`frontend/test/chat_keep_local_test.dart`
- 修改：`frontend/test/offline_start_test.dart`
- 修改：`frontend/test/plugin_ask_page_test.dart`
- 修改：`frontend/test/support/auth_fakes.dart`

**接口：**
- 用到：任务 1、2 的合并和原因，任务 4 的 `BillingNotifier.load()`，任务 5 的 `refreshSelectedDay`，任务 7 的 `refreshProfile`。
- 产出：`appReturnsProvider`（切回来一次加一）；`ChatNotifier.refresh()`、`ChatState.lastAnswered`；`CalendarNotifier.comeBack()`、`syncToday({ask})`；`CalendarService.syncTasks(tasks, {ask})`；`calendarPermission`；`refreshProfile()` 返回取到没有；`dueGreeting` 的结果是 `keys`（要一起记的几个）。

- [ ] **步骤 1：放测试**（第 1 段 diff）

```diff
diff --git a/frontend/test/api_service_chat_test.dart b/frontend/test/api_service_chat_test.dart
index 4554c139..bb45ba93 100644
--- a/frontend/test/api_service_chat_test.dart
+++ b/frontend/test/api_service_chat_test.dart
@@ -143,7 +143,7 @@ void main() {
     expect(await send(), [{'type': 'error', 'code': 'insufficient_credits'}]);
   });
 
-  // testWidgets 里的时间是假的，推进一分钟等于切到后台一分钟再回来：计时器会一起到点
+  // elapseBlocking：时间过去了，计时器没有机会走，和切到后台一样；回来以后到了点的一起响
   testWidgets('回复途中切到后台一分钟再回来：照常收完', (tester) async {
     final reply = StreamController<Uint8List>();
     server.reply = reply.stream;
@@ -154,7 +154,8 @@ void main() {
     await tester.pump(Duration.zero);
     expect(events, [{'type': 'text', 'content': '好'}]); // 正在回复
 
-    await tester.pump(const Duration(minutes: 1));
+    (tester.binding as AutomatedTestWidgetsFlutterBinding).elapseBlocking(const Duration(minutes: 1));
+    await tester.pump();
     reply.add(_sse([{'type': 'text', 'content': '的'}, {'type': 'done'}]));
     unawaited(reply.close());
     await tester.pump();
@@ -163,6 +164,42 @@ void main() {
     expect(events, [{'type': 'text', 'content': '好'}, {'type': 'text', 'content': '的'}, {'type': 'done'}]);
   });
 
+  testWidgets('连接断了却没人说（切走太久、网络换了）：一阵没有动静就当断了，不一直转圈；有心跳的不算', (tester) async {
+    final reply = StreamController<Uint8List>();
+    server.reply = reply.stream;
+    final events = <Map<String, dynamic>>[];
+    Object? error;
+    unawaited(ApiService().sendMessage('你好').forEach(events.add).catchError((Object e) { error = e; }));
+    reply.add(_sse([{'type': 'text', 'content': '好'}]));
+    await tester.pump(Duration.zero);
+    for (var i = 0; i < 60; i++) {
+      reply.add(utf8.encode(': \n\n')); // 服务端每 2 秒一次
+      await tester.pump(const Duration(seconds: 2));
+    }
+    expect(error, isNull);
+
+    for (var i = 0; i < 40; i++) {
+      await tester.pump(const Duration(seconds: 1));
+    }
+    expect(error, isNotNull);
+    expect(events, [{'type': 'text', 'content': '好'}]);
+    unawaited(reply.close());
+  });
+
+  testWidgets('收到「回完了」、连接还没关：不再数，之后也没有计时留着', (tester) async {
+    final reply = StreamController<Uint8List>();
+    server.reply = reply.stream;
+    final events = <Map<String, dynamic>>[];
+    Object? error;
+    final listening = ApiService().sendMessage('你好').listen(events.add, onError: (Object e) => error = e);
+    reply.add(_sse([{'type': 'done'}]));
+    await tester.pump(Duration.zero);
+    expect(events, [{'type': 'done'}]);
+    await tester.pump(const Duration(minutes: 2));
+    expect(error, isNull);
+    unawaited(listening.cancel()); // 还有计时留着的话，框架会报「A Timer is still pending」
+  });
+
   testWidgets('错误内容一直不完：最多等 10 秒，然后照常续期重发，不会一直卡在正在回复', (tester) async {
     server.expired.add('Bearer own-access');
     final stalled = StreamController<Uint8List>();
diff --git a/frontend/test/app_return_test.dart b/frontend/test/app_return_test.dart
new file mode 100644
index 00000000..9306d652
--- /dev/null
+++ b/frontend/test/app_return_test.dart
@@ -0,0 +1,406 @@
+import 'dart:async';
+import 'package:dio/dio.dart';
+import 'package:flutter/material.dart';
+import 'package:flutter/services.dart';
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+import 'package:flutter_secure_storage/flutter_secure_storage.dart';
+import 'package:flutter_test/flutter_test.dart';
+import 'package:go_router/go_router.dart';
+import 'package:mysecretary/main.dart';
+import 'package:mysecretary/models/task.dart';
+import 'package:mysecretary/pages/calendar/task_detail_page.dart';
+import 'package:mysecretary/pages/login/login_page.dart';
+import 'package:mysecretary/providers/auth_provider.dart';
+import 'package:mysecretary/providers/billing_provider.dart';
+import 'package:mysecretary/services/api_service.dart';
+import 'package:mysecretary/services/test_mode.dart';
+import 'package:shared_preferences/shared_preferences.dart';
+import 'package:table_calendar/table_calendar.dart';
+import 'support/fake_http.dart';
+import 'support/l10n_host.dart';
+import 'support/task_fixtures.dart';
+
+const _calendar = MethodChannel('com.example.mysecretary/calendar');
+const _permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
+const _noNetwork = '网络连接失败，请检查网络后重试';
+const _banner = '点数不足，点击充值继续使用';
+
+String _key(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
+
+/// 手机和电脑共用的服务端；回复一句话时按真的流给
+class _Server extends FakeHttp {
+  bool offline = false;
+  final broken = <String>{}; // 这几个接口正在出错
+  int balance = 50;
+  bool isTest = false;
+  final tasks = <Task>[];
+  final history = <Map<String, dynamic>>[];
+  StreamController<Uint8List>? reply;
+
+  void says(int role, String content) => history.add({
+        'id': '${history.length + 1}', 'userId': '1', 'role': role, 'content': content, 'inputType': 1,
+        'createdAt': DateTime.now().toUtc().toIso8601String(),
+      });
+
+  Object _answer(RequestOptions o) => switch (o.path) {
+        '/users/me' => {
+            'id': isTest ? '99' : '1', 'nickname': '小明', 'timezone': 'Asia/Shanghai', 'isTestAccount': isTest,
+            'morningGreetingTime': '00:00:00', 'nightSummaryTime': '00:00:00', // 晚间总结当天到不了，什么时候跑都一样
+          },
+        '/billing/quota' => {'balance': balance, 'estimatedReplies': balance},
+        '/chat/messages' => [...history],
+        '/plugins' => [
+            {'id': 'u-1', 'name': '每日一句', 'intro': '', 'icon': {'glyph': '句', 'color': '#2563EB'}, 'hasDailyCard': true, 'installed': true, 'mine': true},
+          ],
+        '/plugins/daily-cards' => [
+            {'pluginId': 'u-1', 'pluginName': '每日一句', 'card': {'blocks': [{'type': 'text', 'text': '今天的卡片'}]}},
+          ],
+        '/tasks' => {'tasks': [for (final t in tasks) if (t.periodStart == o.queryParameters['date']) taskToJson(t)]},
+        '/tasks/today' || '/tasks/upcoming' => {'tasks': [for (final t in tasks) taskToJson(t)]},
+        '/tasks/calendar-marks' => {
+            'marks': {for (final t in tasks) t.periodStart: tasks.where((x) => x.periodStart == t.periodStart).length},
+          },
+        final path when path.startsWith('/tasks/') => {
+            ...taskToJson(tasks.firstWhere((t) => path == '/tasks/${t.id}')),
+            'ancestors': <Object>[],
+          },
+        _ => {'success': true},
+      };
+
+  @override
+  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
+    if (offline) {
+      requests.add(options);
+      throw DioException.connectionError(requestOptions: options, reason: '断网了');
+    }
+    if (options.method == 'POST' && options.path == '/chat/messages') {
+      requests.add(options);
+      reply = StreamController();
+      return ResponseBody(reply!.stream, 200, headers: {Headers.contentTypeHeader: ['text/event-stream']});
+    }
+    statusOf = (o) => broken.contains(o.path) ? 503 : 200;
+    bodyOf = _answer;
+    return super.fetch(options, requestStream, cancelFuture);
+  }
+}
+
+void main() {
+  TestWidgetsFlutterBinding.ensureInitialized();
+  final today = _key(DateTime.now());
+  late _Server server;
+  late AuthNotifier auth;
+  late int calendarPermission; // 0 没给，1 给了
+  late List<List<String>> written; // 每次写进系统日历的标题
+  late int prompts; // 弹了几次权限请求
+
+  setUp(() {
+    // 今天的问候、卡片都出过了：打开时安安静静的
+    SharedPreferences.setMockInitialValues({
+      'day_greeting_$today': true, 'plugin_daily_cards_$today': true, 'copy_hint_done': true,
+      for (var i = 0; i < 12; i++) 'progress_greeting_${today}_$i': true,
+    });
+    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
+    server = _Server()..says(2, '早先的回复');
+    auth = AuthNotifier(onSignedOut: () async {});
+    ApiService().init(httpClientAdapter: server, onSessionExpired: () => auth.sessionExpired());
+    calendarPermission = 1;
+    written = [];
+    prompts = 0;
+    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
+    messenger.setMockMethodCallHandler(_calendar, (call) async {
+      written.add([for (final e in (call.arguments as Map)['events'] as List) (e as Map)['title'] as String]);
+      return 1;
+    });
+    messenger.setMockMethodCallHandler(_permissions, (call) async {
+      if (call.method == 'requestPermissions') prompts++;
+      return call.method == 'checkPermissionStatus' ? calendarPermission : <int, int>{};
+    });
+  });
+  tearDown(() {
+    TestMode.active = false;
+    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
+    messenger.setMockMethodCallHandler(_calendar, null);
+    messenger.setMockMethodCallHandler(_permissions, null);
+  });
+
+  Future<void> run(WidgetTester tester, [int times = 12]) async {
+    for (var i = 0; i < times; i++) {
+      await tester.pump(const Duration(milliseconds: 50));
+    }
+  }
+
+  Future<void> open(WidgetTester tester, {String? tab}) async {
+    tester.view.physicalSize = const Size(402, 1100);
+    tester.view.devicePixelRatio = 1.0;
+    addTearDown(tester.view.reset);
+    await tester.runAsync(auth.checkAuth); // main() 启动时做的事
+    await tester.pumpWidget(ProviderScope(
+      overrides: [authProvider.overrideWith((_) => auth), testLanguageOverride],
+      child: const MySecretaryApp(),
+    ));
+    final container = ProviderScope.containerOf(tester.element(find.byType(MySecretaryApp)));
+    if (container.read(authProvider).isLoggedIn) unawaited(container.read(billingProvider.notifier).load()); // 也是 main() 做的
+    await run(tester, 20);
+    if (tab != null) {
+      await tester.tap(find.text(tab).last);
+      await run(tester, 20);
+    }
+    written.clear();
+    server.requests.clear();
+  }
+
+  void send(WidgetTester tester, List<AppLifecycleState> states) => states.forEach(tester.binding.handleAppLifecycleStateChanged);
+  void leave(WidgetTester tester) =>
+      send(tester, const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]);
+  Future<void> comeBack(WidgetTester tester) async {
+    send(tester, const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
+    await run(tester);
+  }
+
+  List<String> asked() => [for (final r in server.requests) '${r.method} ${r.path}'];
+  int dots(WidgetTester tester) =>
+      tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).eventLoader!(DateTime.now()).length;
+  Future<void> say(WidgetTester tester, String text) async {
+    await tester.enterText(find.byKey(const Key('chat-input')).last, text);
+    await tester.tap(find.byKey(const Key('chat-send')).last);
+    await run(tester, 4);
+  }
+  Future<void> newDay() async {
+    final prefs = await SharedPreferences.getInstance();
+    await prefs.clear();
+    await prefs.setBool('copy_hint_done', true);
+  }
+
+  testWidgets('Scenario 在电脑上加了任务：停在日历页的，列表和圆点都是新的，不闪加载中', (tester) async {
+    await open(tester, tab: '日历');
+    expect([find.text('暂无安排').evaluate().length, dots(tester)], [1, 0]);
+    leave(tester);
+    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
+    send(tester, const [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]);
+    for (var i = 0; i < 12; i++) {
+      await tester.pump(const Duration(milliseconds: 20));
+      expect(find.byType(CircularProgressIndicator), findsNothing);
+    }
+    expect([find.text('开会').evaluate().length, dots(tester)], [1, 1]);
+  });
+
+  testWidgets('Scenario 在电脑上加了任务，再打开手机：写进系统日历，不用切标签、不用说话', (tester) async {
+    await open(tester, tab: '我的');
+    leave(tester);
+    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
+    await comeBack(tester);
+    expect([written, prompts], [[['开会']], 0]);
+  });
+
+  testWidgets('Scenario 没给日历权限的切回来：不写、也不弹；任务照取，好排提醒', (tester) async {
+    calendarPermission = 0;
+    await open(tester, tab: '我的');
+    leave(tester);
+    await comeBack(tester);
+    expect([written, prompts], [<List<String>>[], 0]);
+    expect(asked(), contains('GET /tasks/upcoming'));
+  });
+
+  testWidgets('停在任务详情的：详情是新的，不闪加载中', (tester) async {
+    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
+    await open(tester);
+    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
+    await run(tester, 20);
+    leave(tester);
+    server.tasks[0] = makeTask(id: '7', title: '开会改到四点', periodStart: today);
+    await comeBack(tester);
+    expect(find.descendant(of: find.byType(TaskDetailPage), matching: find.text('开会改到四点')), findsOneWidget);
+  });
+
+  testWidgets('Scenario 放了一夜：停在聊天页的，出早上的问候和今天的卡片；在电脑上说的话排在问候上面', (tester) async {
+    await open(tester);
+    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [0, 0]);
+    leave(tester);
+    await newDay();
+    server.says(1, '昨晚在电脑上说的');
+    await comeBack(tester);
+    expect(find.textContaining('早上好'), findsOneWidget);
+    expect(find.text('今天的卡片'), findsOneWidget);
+    expect(tester.getTopLeft(find.text('昨晚在电脑上说的')).dy, lessThan(tester.getTopLeft(find.textContaining('早上好')).dy));
+
+    for (var i = 0; i < 2; i++) {
+      leave(tester);
+      await comeBack(tester);
+    }
+    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [1, 1]); // 出过的不再出
+  });
+
+  testWidgets('早上没取到今天的任务：先不说，不说成「今天没有安排」；下次再打开照样问候', (tester) async {
+    await open(tester);
+    leave(tester);
+    await newDay();
+    server.broken.add('/tasks/today');
+    await comeBack(tester);
+    expect([find.text('智能问候').evaluate().length, find.text('今天的卡片').evaluate().length], [0, 1]);
+
+    leave(tester);
+    server
+      ..broken.clear()
+      ..tasks.add(makeTask(id: '7', title: '开会', periodStart: today, startTime: '09:00:00'));
+    await comeBack(tester);
+    expect(find.textContaining('• 开会（09:00）'), findsOneWidget);
+  });
+
+  testWidgets('回来时聊天页被任务详情盖着：先不出问候，回到聊天页再出', (tester) async {
+    server.tasks.add(makeTask(id: '7', title: '开会', periodStart: today));
+    await open(tester);
+    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/task/7');
+    await run(tester, 20);
+    leave(tester);
+    await newDay();
+    await comeBack(tester);
+    expect((await SharedPreferences.getInstance()).getBool('day_greeting_$today'), isNull);
+    await tester.tap(find.byType(BackButton));
+    await run(tester, 30);
+    expect(find.textContaining('早上好'), findsOneWidget);
+    expect(find.text('今天的卡片'), findsOneWidget);
+  });
+
+  testWidgets('Scenario 切回来时没网：原来的都在，什么都不提示；写了一半的字也在', (tester) async {
+    await open(tester);
+    await tester.enterText(find.byKey(const Key('chat-input')), '后天下午跟');
+    leave(tester);
+    server.offline = true;
+    await comeBack(tester);
+    await run(tester, 200);
+    expect(find.text('早先的回复'), findsOneWidget);
+    expect(find.text('后天下午跟'), findsOneWidget);
+    expect([find.text(_noNetwork).evaluate().length, find.byType(SnackBar).evaluate().length], [0, 0]);
+  });
+
+  testWidgets('刚唤醒时网络还没通：过几秒再试，通了就是新的，问候也不会丢', (tester) async {
+    await open(tester);
+    leave(tester);
+    await newDay();
+    server
+      ..offline = true
+      ..says(1, '在电脑上说的');
+    await comeBack(tester);
+    expect(find.text('在电脑上说的'), findsNothing);
+    server.offline = false;
+    await run(tester, 80); // 4 秒
+    expect(find.text('在电脑上说的'), findsOneWidget);
+    expect(find.textContaining('早上好'), findsOneWidget);
+  });
+
+  testWidgets('一直没网：试几次就停，不在后面一直连', (tester) async {
+    await open(tester, tab: '我的');
+    leave(tester);
+    server.offline = true;
+    await comeBack(tester);
+    await run(tester, 400);
+    final tries = asked().where((r) => r == 'GET /users/me').length;
+    expect(tries, inInclusiveRange(2, 5));
+    await tester.pump(const Duration(minutes: 5));
+    expect(asked().where((r) => r == 'GET /users/me').length, tries);
+  });
+
+  testWidgets('只是拉下通知栏、弹了系统窗口：不算回来，聊天、日历、点数都不重取', (tester) async {
+    await open(tester);
+    send(tester, const [AppLifecycleState.inactive, AppLifecycleState.resumed]);
+    await run(tester);
+    expect(asked().toSet(), {'GET /plugins', 'GET /users/me'}); // 这两样原来就是这样
+    expect(written, isEmpty);
+  });
+
+  testWidgets('没登录的：什么都不取', (tester) async {
+    FlutterSecureStorage.setMockInitialValues({});
+    await open(tester);
+    expect(find.byType(LoginPage), findsOneWidget);
+    leave(tester);
+    await comeBack(tester);
+    expect(asked(), isEmpty);
+  });
+
+  testWidgets('在测试账户里：聊天照样是新的；不写系统日历、不取来排提醒', (tester) async {
+    await const FlutterSecureStorage().write(key: 'test_mode', value: '1');
+    server.isTest = true;
+    await open(tester);
+    leave(tester);
+    server.says(1, '在电脑上说的');
+    await comeBack(tester);
+    expect(find.text('在电脑上说的'), findsOneWidget);
+    expect(written, isEmpty);
+    expect(asked(), isNot(contains('GET /tasks/upcoming')));
+  });
+
+  testWidgets('Scenario 别处加了点数：横幅消失，能直接输入', (tester) async {
+    server.balance = 0;
+    await open(tester);
+    expect(find.text(_banner), findsOneWidget);
+    leave(tester);
+    server.balance = 100;
+    await comeBack(tester);
+    expect(find.text(_banner), findsNothing);
+    expect(tester.widget<TextField>(find.byKey(const Key('chat-input'))).enabled, isTrue);
+  });
+
+  group('回复途中切走', () {
+    testWidgets('回来时还在回：先不重取，回完了再取', (tester) async {
+      await open(tester);
+      await say(tester, '明天三点开会');
+      server.requests.clear();
+      leave(tester);
+      await comeBack(tester);
+      expect(asked(), isNot(contains('GET /chat/messages')));
+      server..says(1, '明天三点开会')..says(2, '加好了');
+      server.reply!
+        ..add(Uint8List.fromList('data: {"type":"text","content":"OK"}\n\ndata: {"type":"done"}\n\n'.codeUnits))
+        ..close(); // ignore: discarded_futures
+      await run(tester);
+      expect(find.text('加好了'), findsOneWidget);
+    });
+
+    testWidgets('连接在切走的时候断了，其实秘书已经回好：看到的是回复，不写没网', (tester) async {
+      await open(tester);
+      await say(tester, '明天三点开会');
+      leave(tester);
+      server..says(1, '明天三点开会')..says(2, '加好了');
+      await comeBack(tester);
+      server.reply!
+        ..addError(const HttpExceptionLike())
+        ..close(); // ignore: discarded_futures
+      await run(tester);
+      expect([find.text('加好了').evaluate().length, find.text(_noNetwork).evaluate().length], [1, 0]);
+      expect(find.text('明天三点开会'), findsOneWidget);
+    });
+
+    testWidgets('切走之前就写了没网，回来时秘书其实回好了：原因收起来', (tester) async {
+      await open(tester);
+      await say(tester, '明天三点开会');
+      server.reply!
+        ..addError(const HttpExceptionLike())
+        ..close(); // ignore: discarded_futures
+      await run(tester);
+      expect(find.text(_noNetwork), findsOneWidget);
+      leave(tester);
+      server..says(1, '明天三点开会')..says(2, '加好了');
+      await comeBack(tester);
+      expect([find.text('加好了').evaluate().length, find.text(_noNetwork).evaluate().length], [1, 0]);
+    });
+
+    testWidgets('真的没有回好：原因还写着', (tester) async {
+      await open(tester);
+      await say(tester, '明天三点开会');
+      leave(tester);
+      await comeBack(tester);
+      server.reply!
+        ..addError(const HttpExceptionLike())
+        ..close(); // ignore: discarded_futures
+      await run(tester);
+      expect(find.text(_noNetwork), findsOneWidget);
+    });
+  });
+}
+
+/// 读到一半断了，系统抛的英文错误
+class HttpExceptionLike implements Exception {
+  const HttpExceptionLike();
+  @override
+  String toString() => 'Connection closed while receiving data';
+}
diff --git a/frontend/test/avatar_sync_test.dart b/frontend/test/avatar_sync_test.dart
index b3c0b085..e25a9b3b 100644
--- a/frontend/test/avatar_sync_test.dart
+++ b/frontend/test/avatar_sync_test.dart
@@ -456,5 +456,8 @@ class _CountingAuth extends AuthNotifier {
   final void Function() onRefresh;
 
   @override
-  Future<void> refreshProfile() async => onRefresh();
+  Future<bool> refreshProfile() async {
+    onRefresh();
+    return true;
+  }
 }
diff --git a/frontend/test/calendar_load_state_test.dart b/frontend/test/calendar_load_state_test.dart
index 99cca622..279b7e1c 100644
--- a/frontend/test/calendar_load_state_test.dart
+++ b/frontend/test/calendar_load_state_test.dart
@@ -225,6 +225,59 @@ void main() {
     expect([ids(n), n.state.error], [['a', '取消的'], null]);
   });
 
+  group('过了零点', () {
+    late DateTime clock;
+    CalendarNotifier at(DateTime start) {
+      clock = start;
+      return CalendarNotifier(
+        now: () => clock,
+        fetchUpcoming: () async => [],
+        syncCalendarIfAllowed: (_) async => false,
+        syncCalendar: (_) async => false,
+        scheduleReminders: (_) async {},
+        fetchDayTasks: (_) async => [],
+        fetchMarks: (_) async => {},
+      );
+    }
+
+    test('选中「今天」的，切回来、再打开日历页都跟到新的今天', () async {
+      for (final back in <Future<void> Function(CalendarNotifier)>[(n) => n.comeBack(), (n) => n.init()]) {
+        final n = at(DateTime(2026, 12, 31, 22));
+        await n.init();
+        clock = DateTime(2027, 1, 1, 8);
+        await back(n);
+        expect(key(n.state.selectedDate), '2027-01-01');
+      }
+    });
+
+    test('选中别的日子的不动；当天再切回来也不动', () async {
+      final n = at(DateTime(2026, 12, 31, 22));
+      await n.selectDate(DateTime(2026, 12, 25));
+      clock = DateTime(2027, 1, 1, 8);
+      await n.comeBack();
+      expect(key(n.state.selectedDate), '2026-12-25');
+      await n.selectDate(DateTime(2026, 12, 31)); // 昨天，自己点的
+      await n.comeBack();
+      expect(key(n.state.selectedDate), '2026-12-31');
+    });
+  });
+
+  test('切回来同步：不弹权限的那种；没写成也照样排提醒，不上报', () async {
+    final log = <String>[];
+    final n = CalendarNotifier(
+      fetchUpcoming: () async => [makeTask()],
+      syncCalendar: (_) async => throw StateError('会弹权限请求的那种'),
+      syncCalendarIfAllowed: (_) async {
+        log.add('看有没有权限');
+        return false;
+      },
+      scheduleReminders: (tasks) async => log.add('排 ${tasks.length} 条提醒'),
+      reportAck: (_, __, ___) async => log.add('上报'),
+    );
+    await n.comeBack();
+    expect(log, ['排 1 条提醒', '看有没有权限']);
+  });
+
   test('换了人：上一个人的任务不留着', () async {
     FlutterSecureStorage.setMockInitialValues({});
     ApiService().init(httpClientAdapter: FakeHttp()
diff --git a/frontend/test/calendar_page_state_test.dart b/frontend/test/calendar_page_state_test.dart
index 14cdcf85..cf2dbfc3 100644
--- a/frontend/test/calendar_page_state_test.dart
+++ b/frontend/test/calendar_page_state_test.dart
@@ -166,6 +166,22 @@ void main() {
     expect(marksAsked, [key(today).substring(0, 7)]); // 月历也回到今天
   });
 
+  testWidgets('选中的日子换到别的月（过了零点）：月历跟着翻过去；人自己翻到别的月的不动', (tester) async {
+    await open(tester);
+    DateTime shown() => tester.widget<TableCalendar<Task>>(find.byType(TableCalendar<Task>)).focusedDay;
+    final next = DateTime(today.year, today.month + 1, 1);
+    unawaited(container.read(calendarProvider.notifier).selectDate(next));
+    await tester.pumpAndSettle();
+    expect(key(shown()), key(next));
+
+    await tester.tap(find.byIcon(Icons.chevron_right_rounded).first);
+    await tester.pumpAndSettle();
+    final browsing = key(shown());
+    unawaited(container.read(calendarProvider.notifier).selectDate(next.add(const Duration(days: 1))));
+    await tester.pumpAndSettle();
+    expect(key(shown()), browsing);
+  });
+
   testWidgets('停在日历页时登录失效：不再去取', (tester) async {
     await open(tester);
     marksAsked.clear();
diff --git a/frontend/test/calendar_permission_test.dart b/frontend/test/calendar_permission_test.dart
index d003ecd5..d4fe926b 100644
--- a/frontend/test/calendar_permission_test.dart
+++ b/frontend/test/calendar_permission_test.dart
@@ -1,14 +1,16 @@
-import 'package:flutter/foundation.dart';
+import 'dart:io';
 import 'package:flutter_test/flutter_test.dart';
 import 'package:mysecretary/services/calendar_permission.dart';
 import 'package:permission_handler/permission_handler.dart';
 
 void main() {
-  test('iOS 申请日历完整访问，不申请仅添加', () {
-    expect(calendarPermissionFor(TargetPlatform.iOS), Permission.calendarFullAccess);
+  test('申请的是读和写：同步要先读出以前写过的事件', () {
+    expect(calendarPermission, Permission.calendarFullAccess);
   });
 
-  test('Android 仍然申请写日历权限', () {
-    expect(calendarPermissionFor(TargetPlatform.android), Permission.calendarWriteOnly);
+  test('安卓写系统日历之前，读和写两项都查', () {
+    final kotlin = File('android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt').readAsStringSync();
+    expect(kotlin, contains('CALENDAR_PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)'));
+    expect(RegExp(r'checkSelfPermission\(this, (\w[\w.]*)\)').allMatches(kotlin).map((m) => m[1]), ['it']);
   });
 }
diff --git a/frontend/test/calendar_service_test.dart b/frontend/test/calendar_service_test.dart
index 9ff82a34..66aef99f 100644
--- a/frontend/test/calendar_service_test.dart
+++ b/frontend/test/calendar_service_test.dart
@@ -1,3 +1,4 @@
+import 'package:flutter/foundation.dart';
 import 'package:flutter/services.dart';
 import 'package:flutter_test/flutter_test.dart';
 import 'package:mysecretary/services/calendar_service.dart';
@@ -43,4 +44,29 @@ void main() {
 
     expect((calls.single.arguments as Map)['events'], isEmpty);
   });
+
+  group('不弹权限请求的同步', () {
+    const permissions = MethodChannel('flutter.baseflow.com/permissions/methods');
+    for (final (os, asked) in [(TargetPlatform.iOS, 37), (TargetPlatform.android, 37)]) { // 37 是读和写都要
+      test('$os：先看有没有权限，没有就不叫系统日历；有才写', () async {
+        debugDefaultTargetPlatformOverride = os;
+        addTearDown(() => debugDefaultTargetPlatformOverride = null);
+        var granted = 0;
+        final checked = <MethodCall>[];
+        final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
+        messenger.setMockMethodCallHandler(permissions, (call) async {
+          checked.add(call);
+          return granted;
+        });
+        addTearDown(() => messenger.setMockMethodCallHandler(permissions, null));
+
+        expect(await CalendarService().syncTasks([], ask: false), isFalse);
+        expect(calls, isEmpty);
+        granted = 1;
+        expect(await CalendarService().syncTasks([], ask: false), isTrue);
+        expect(calls.single.method, 'syncEvents');
+        expect({for (final c in checked) (c.method, c.arguments)}, {('checkPermissionStatus', asked)});
+      });
+    }
+  });
 }
diff --git a/frontend/test/chat_greetings_test.dart b/frontend/test/chat_greetings_test.dart
index 1adda287..180dfa20 100644
--- a/frontend/test/chat_greetings_test.dart
+++ b/frontend/test/chat_greetings_test.dart
@@ -44,21 +44,21 @@ void main() {
     // 到这个时间打开聊天页：该说的说了就记下
     Greeting? open(int hour, [int minute = 0, String night = '21:00:00']) {
       final due = dueGreeting(DateTime(2026, 12, 24, hour, minute), morning: '07:30:00', night: night, said: said.contains);
-      if (due != null) said.add(due.key);
+      said.addAll(due?.keys ?? const []);
       return due?.kind;
     }
 
     test('没到早上的时间：三种都没有', () => expect([open(0), open(7, 29)], [null, null]));
     test('早上一次，之后每两小时一次进展', () {
-      expect([open(7, 30), open(8), open(8, 30), open(9, 59), open(10)],
-          [Greeting.morning, Greeting.progress, null, null, Greeting.progress]);
+      expect([open(7, 30), open(7, 31), open(8), open(8, 30), open(9, 59), open(10)],
+          [Greeting.morning, null, Greeting.progress, null, null, Greeting.progress]); // 刚说完早上好，不接着问进展
       expect(said, contains('day_greeting_2026-12-24'));
     });
     test('Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」', () {
       expect([open(21, 30), open(21, 31), open(23, 59)], [Greeting.evening, null, null]);
     });
     test('晚间总结按分钟算', () {
-      expect([open(21, 0, '21:30:00'), open(21, 29, '21:30:00'), open(21, 30, '21:30:00')],
+      expect([open(19, 0, '21:30:00'), open(21, 29, '21:30:00'), open(21, 30, '21:30:00')],
           [Greeting.morning, Greeting.progress, Greeting.evening]);
     });
     test('晚间总结说过以后又改晚了：不再问进展', () {
diff --git a/frontend/test/chat_keep_local_test.dart b/frontend/test/chat_keep_local_test.dart
index 71d3966b..182555b0 100644
--- a/frontend/test/chat_keep_local_test.dart
+++ b/frontend/test/chat_keep_local_test.dart
@@ -1,4 +1,5 @@
 import 'dart:async';
+import 'package:dio/dio.dart';
 import 'package:flutter/material.dart';
 import 'package:flutter/services.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
@@ -140,6 +141,54 @@ void main() {
     expect(seen(), ['早先的回复', '新的']);
   });
 
+  test('先取的没取到、还晚到，后取的已经用上了：不写原因', () async {
+    final slow = Completer<void>();
+    var calls = 0;
+    http.beforeFetch = (o) async {
+      if (++calls > 1) return;
+      await slow.future;
+      throw DioException.connectionError(requestOptions: o, reason: '断网了');
+    };
+    final first = chat.loadHistory(refresh: true);
+    await tick();
+    await chat.loadHistory(refresh: true);
+    slow.complete();
+    await first;
+    expect([seen(), chat.state.loadError, chat.state.isLoading], [['早先的回复'], null, false]);
+  });
+
+  test('切回来的重取还没回来，又说了一句、又切走一次：断了以后照样再取一次，看得到回答', () async {
+    await chat.loadHistory(refresh: true);
+    final slow = Completer<void>();
+    var calls = 0;
+    http
+      ..beforeFetch = (o) async {
+        o.extra['body'] = history; // 服务端收到请求那一刻的
+        if (++calls == 1) await slow.future;
+      }
+      ..bodyOf = (o) => o.extra['body'] as Object;
+    final first = chat.refresh();
+    await tick();
+    final sending = chat.sendMessage('明天三点开会');
+    unawaited(chat.refresh()); // 又切走过一次，正在回复
+    history = [...history, _saved(2, 1, '明天三点开会'), _saved(3, 2, '加好了')];
+    reply.addError(Exception('断了'));
+    await sending;
+    expect([seen(), chat.state.error], [['早先的回复', '明天三点开会', '加好了'], null]);
+    slow.complete();
+    await first;
+    expect(seen(), ['早先的回复', '明天三点开会', '加好了']); // 先发的晚到，不盖掉
+  });
+
+  test('切回来时 App 和聊天页同时叫重取：只取一次', () async {
+    await chat.loadHistory(refresh: true);
+    final before = http.requests.length;
+    await Future.wait([chat.refresh(), chat.refresh()]);
+    expect(http.requests, hasLength(before + 1));
+    await chat.refresh();
+    expect(http.requests, hasLength(before + 2)); // 之后再切回来，照样取
+  });
+
   test('在聊天里清空了测试数据：以前的整段不要，问候也不留', () async {
     await chat.loadHistory(refresh: true);
     chat.addProactiveGreeting('早上好');
diff --git a/frontend/test/offline_start_test.dart b/frontend/test/offline_start_test.dart
index dc948d6a..02f6345e 100644
--- a/frontend/test/offline_start_test.dart
+++ b/frontend/test/offline_start_test.dart
@@ -313,6 +313,7 @@ void main() {
       expect(pages(), [0, 0, 1]);
       offline = true;
       switchBack(tester);
+      await tester.pump(const Duration(seconds: 10)); // 等它试完几次
       await run(tester, 20);
       expect(pages(), [0, 0, 1]);
     });
diff --git a/frontend/test/plugin_ask_page_test.dart b/frontend/test/plugin_ask_page_test.dart
index dad6b4d6..de022330 100644
--- a/frontend/test/plugin_ask_page_test.dart
+++ b/frontend/test/plugin_ask_page_test.dart
@@ -320,6 +320,27 @@ void main() {
     expect(onPage(find.text(_question)), findsOneWidget);
   });
 
+  testWidgets('回的那句断在半路：先重新问；切走再回来，发现其实记好了，就不再问', (tester) async {
+    await openApp(tester);
+    await say(tester, '62.4');
+    expect(onPage(find.text(_question)), findsOneWidget); // 回的时候补进对话里的那句
+    reply.addError(DioException.connectionError(requestOptions: RequestOptions(path: '/chat/messages'), reason: '断网了'));
+    await settle(tester);
+    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsOneWidget);
+    expect(hint(tester), '回一句就行');
+
+    history = [_saved('1', 2, '改好了'), _saved('2', 2, _question), _saved('3', 1, '62.4'), _saved('4', 2, '记好了')];
+    for (final s in const [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused,
+      AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
+      tester.binding.handleAppLifecycleStateChanged(s);
+    }
+    await settle(tester);
+    expect(onPage(find.text('记好了')), findsOneWidget);
+    expect(onPage(find.text('网络连接失败，请检查网络后重试')), findsNothing);
+    expect(onPage(find.text(_question)), findsOneWidget); // 只有记录里那句，下面没有再问
+    expect(hint(tester), isNot('回一句就行'));
+  });
+
   testWidgets('第一次取列表失败，点重试：转圈等着，不说没找到', (tester) async {
     pluginsStatus = 0;
     http.beforeFetch = (o) async {
diff --git a/frontend/test/support/auth_fakes.dart b/frontend/test/support/auth_fakes.dart
index bdefdf35..1c94f3ac 100644
--- a/frontend/test/support/auth_fakes.dart
+++ b/frontend/test/support/auth_fakes.dart
@@ -23,7 +23,7 @@ class LoggedInAuth extends AuthNotifier {
   Future<void> updateSettings(Map<String, dynamic> settings) async {}
 
   @override
-  Future<void> refreshProfile() async {}
+  Future<bool> refreshProfile() async => true;
 }
 
 AppUser testAccountUser({String id = '1', bool isTest = false, bool canUse = false, String? nickname}) => AppUser(
@@ -71,7 +71,7 @@ class FakeAccountAuth extends AuthNotifier {
   }
 
   @override
-  Future<void> refreshProfile() async {}
+  Future<bool> refreshProfile() async => true;
 
   @override
   Future<void> updateSettings(Map<String, dynamic> settings) async {}
```

- [ ] **步骤 2：看着它失败**

运行：`cd frontend && flutter test --no-pub test/api_service_chat_test.dart test/app_return_test.dart test/avatar_sync_test.dart test/calendar_load_state_test.dart test/calendar_page_state_test.dart test/calendar_permission_test.dart test/calendar_service_test.dart test/chat_greetings_test.dart test/chat_keep_local_test.dart test/offline_start_test.dart test/plugin_ask_page_test.dart`

预期：编译不过，因为要测的东西还没有：`test/calendar_load_state_test.dart`、`test/calendar_permission_test.dart`、`test/calendar_service_test.dart`、`test/chat_greetings_test.dart`、`test/chat_keep_local_test.dart`；
16 条失败，都因为还没有这个功能：

- api_service_chat_test.dart：连接断了却没人说（切走太久、网络换了）：一阵没有动静就当断了，不一直转圈；有心跳的不算
- app_return_test.dart：Scenario 在电脑上加了任务：停在日历页的，列表和圆点都是新的，不闪加载中
- app_return_test.dart：Scenario 在电脑上加了任务，再打开手机：写进系统日历，不用切标签、不用说话
- app_return_test.dart：Scenario 没给日历权限的切回来：不写、也不弹；任务照取，好排提醒
- app_return_test.dart：停在任务详情的：详情是新的，不闪加载中
- app_return_test.dart：Scenario 放了一夜：停在聊天页的，出早上的问候和今天的卡片；在电脑上说的话排在问候上面
- app_return_test.dart：早上没取到今天的任务：先不说，不说成「今天没有安排」；下次再打开照样问候
- app_return_test.dart：回来时聊天页被任务详情盖着：先不出问候，回到聊天页再出
- app_return_test.dart：刚唤醒时网络还没通：过几秒再试，通了就是新的，问候也不会丢
- app_return_test.dart：一直没网：试几次就停，不在后面一直连
- app_return_test.dart：在测试账户里：聊天照样是新的；不写系统日历、不取来排提醒
- app_return_test.dart：Scenario 别处加了点数：横幅消失，能直接输入
- app_return_test.dart：回复途中切走 连接在切走的时候断了，其实秘书已经回好：看到的是回复，不写没网
- app_return_test.dart：回复途中切走 切走之前就写了没网，回来时秘书其实回好了：原因收起来
- calendar_page_state_test.dart：选中的日子换到别的月（过了零点）：月历跟着翻过去；人自己翻到别的月的不动
- plugin_ask_page_test.dart：回的那句断在半路：先重新问；切走再回来，发现其实记好了，就不再问

- [ ] **步骤 3：放实现**（第 2 段 diff）

```diff
diff --git a/frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt b/frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt
index 2c6bd09c..63075638 100644
--- a/frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt
+++ b/frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt
@@ -18,6 +18,8 @@ class MainActivity : FlutterActivity() {
     private val SPEECH_CHANNEL = "com.example.mysecretary/speech"
     private val CALENDAR_CHANNEL = "com.example.mysecretary/calendar"
     private val CALENDAR_PERMISSION_REQUEST = 101
+    // 要先读出、删掉以前写过的，所以读和写都要。旧版的引导页只要过「写」，这里再要一次，系统直接给，不会再弹
+    private val CALENDAR_PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
 
     private var pendingCalendarResult: MethodChannel.Result? = null
     private var pendingCalendarEvents: List<Map<String, Any>>? = null
@@ -53,17 +55,14 @@ class MainActivity : FlutterActivity() {
                         val rangeStart = call.argument<Long>("rangeStart") ?: 0L
                         val rangeEnd = call.argument<Long>("rangeEnd") ?: 0L
 
-                        if (ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_CALENDAR)
-                            != PackageManager.PERMISSION_GRANTED) {
+                        if (CALENDAR_PERMISSIONS.any {
+                                ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
+                            }) {
                             pendingCalendarResult = result
                             pendingCalendarEvents = events
                             pendingCalendarRangeStart = rangeStart
                             pendingCalendarRangeEnd = rangeEnd
-                            ActivityCompat.requestPermissions(
-                                this,
-                                arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR),
-                                CALENDAR_PERMISSION_REQUEST
-                            )
+                            ActivityCompat.requestPermissions(this, CALENDAR_PERMISSIONS, CALENDAR_PERMISSION_REQUEST)
                         } else {
                             val count = doSyncEvents(events, rangeStart, rangeEnd)
                             result.success(count)
diff --git a/frontend/lib/main.dart b/frontend/lib/main.dart
index 1b80ffd9..d39eafd5 100644
--- a/frontend/lib/main.dart
+++ b/frontend/lib/main.dart
@@ -9,7 +9,10 @@ import 'services/crash/crash_reporter.dart';
 import 'services/crash/native_crash.dart';
 import 'services/page_tracker.dart';
 import 'services/legal_service.dart';
+import 'providers/app_return_provider.dart';
 import 'providers/auth_provider.dart';
+import 'providers/calendar_provider.dart';
+import 'providers/chat_provider.dart';
 import 'providers/plugins_provider.dart';
 import 'providers/task_reminder_provider.dart';
 import 'services/task_reminder/task_reminder_scheduler.dart';
@@ -107,6 +110,9 @@ class MySecretaryApp extends ConsumerStatefulWidget {
 }
 
 class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBindingObserver {
+  bool _away = false; // 真的切走了：到过后台。只是拉下通知栏、弹系统窗口的不算
+  int _returns = 0;
+
   @override
   void initState() {
     super.initState();
@@ -122,12 +128,38 @@ class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBin
 
   @override
   void didChangeAppLifecycleState(AppLifecycleState lifecycleState) {
-    if (lifecycleState == AppLifecycleState.resumed && ref.read(authProvider).isLoggedIn) {
-      ref.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
+    if (lifecycleState == AppLifecycleState.hidden) _away = true;
+    if (lifecycleState != AppLifecycleState.resumed) return;
+    final back = _away;
+    _away = false;
+    if (!ref.read(authProvider).isLoggedIn) return;
+    ref.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
+    if (back) {
+      _comeBack(); // ignore: discarded_futures
+    } else {
       ref.read(authProvider.notifier).refreshProfile(); // ignore: discarded_futures
     }
   }
 
+  /// 先确认还是同一个人登录着，再重取。刚唤醒的那几秒网络常常还没通，多试几次
+  Future<void> _comeBack() async {
+    final turn = ++_returns;
+    final id = ref.read(authProvider).user?.id;
+    bool over() => !mounted || turn != _returns || ref.read(authProvider).user?.id != id; // 又切走过一次的，由后一次管
+    for (var tries = 0; tries < 4; tries++) {
+      if (tries > 0) await Future<void>.delayed(const Duration(seconds: 2));
+      if (over()) return;
+      final fresh = await ref.read(authProvider.notifier).refreshProfile();
+      if (over()) return;
+      if (!fresh) continue;
+      ref.read(billingProvider.notifier).load(); // ignore: discarded_futures
+      ref.read(chatProvider.notifier).refresh(); // ignore: discarded_futures
+      ref.read(calendarProvider.notifier).comeBack(); // ignore: discarded_futures
+      ref.read(appReturnsProvider.notifier).state++;
+      return;
+    }
+  }
+
   @override
   Widget build(BuildContext context) {
     // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销），或者从「连不上」变成有了结果时，
diff --git a/frontend/lib/pages/calendar/calendar_page.dart b/frontend/lib/pages/calendar/calendar_page.dart
index 9fdeb6bb..d9ea766a 100644
--- a/frontend/lib/pages/calendar/calendar_page.dart
+++ b/frontend/lib/pages/calendar/calendar_page.dart
@@ -5,6 +5,7 @@ import 'package:table_calendar/table_calendar.dart';
 import '../../l10n/date_text.dart';
 import '../../l10n/l10n_ext.dart';
 import '../../models/chat_context.dart';
+import '../../providers/app_return_provider.dart';
 import '../../providers/auth_provider.dart';
 import '../../providers/calendar_provider.dart';
 import '../../providers/chat_provider.dart';
@@ -77,6 +78,13 @@ class _CalendarPageState extends ConsumerState<CalendarPage> {
     ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
       if (next != prev) ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay);
     });
+    ref.listen<int>(appReturnsProvider, (_, __) => ref.read(calendarProvider.notifier).refreshSelectedDay(marksMonth: _focusedDay));
+    // 过了零点，选中的「今天」换成新的一天：月历停在原来那个月的，跟着翻过去
+    ref.listen<DateTime>(calendarProvider.select((s) => s.selectedDate), (before, now) {
+      if (before == null || _focusedDay.year != before.year || _focusedDay.month != before.month) return;
+      setState(() => _focusedDay = now);
+      if (now.month != before.month) ref.read(calendarProvider.notifier).loadMonthMarks(month: now);
+    });
     // 停在这一页时换了账户、清空了测试数据：日历整个重来，什么都还没取
     ref.listen(calendarProvider.notifier, (_, __) {
       if (!ref.read(authProvider).isLoggedIn) return; // 登录失效了，马上去登录页
diff --git a/frontend/lib/pages/calendar/task_detail_page.dart b/frontend/lib/pages/calendar/task_detail_page.dart
index b6156bc8..1d6f4ef2 100644
--- a/frontend/lib/pages/calendar/task_detail_page.dart
+++ b/frontend/lib/pages/calendar/task_detail_page.dart
@@ -4,6 +4,7 @@ import '../../l10n/app_language.dart';
 import '../../l10n/date_text.dart';
 import '../../l10n/l10n_ext.dart';
 import '../../models/chat_context.dart';
+import '../../providers/app_return_provider.dart';
 import '../../providers/calendar_provider.dart';
 import '../../providers/chat_provider.dart';
 import '../../services/api_error.dart';
@@ -53,7 +54,7 @@ class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
     }
   }
 
-  // 聊天回复结束后静默重取：成功就替换（包括从「任务不存在」恢复），失败就保留现在显示的内容，不切到加载中，也不显示整页错误
+  // 聊天回复结束、从后台切回来以后静默重取：成功就替换（包括从「任务不存在」恢复），失败就保留现在显示的内容，不切到加载中，也不显示整页错误
   Future<void> _refresh() async {
     try {
       final detail = await ApiService().getTaskDetail(widget.taskId);
@@ -64,7 +65,7 @@ class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
         _loading = false;
       });
     } catch (e) {
-      debugPrint('回复结束后刷新任务详情失败: $e');
+      debugPrint('刷新任务详情失败: $e');
     }
   }
 
@@ -120,6 +121,7 @@ class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
     ref.listen<int>(chatProvider.select((s) => s.completedReplies), (prev, next) {
       if (next != prev) _refresh();
     });
+    ref.listen<int>(appReturnsProvider, (_, __) => _refresh());
     return Scaffold(
       appBar: AppBar(
         title: Text(l.taskDetailTitle),
diff --git a/frontend/lib/pages/chat/chat_page.dart b/frontend/lib/pages/chat/chat_page.dart
index ea1e1815..8ee39844 100644
--- a/frontend/lib/pages/chat/chat_page.dart
+++ b/frontend/lib/pages/chat/chat_page.dart
@@ -2,6 +2,8 @@ import 'package:flutter/material.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import 'package:shared_preferences/shared_preferences.dart';
 import '../../l10n/l10n_ext.dart';
+import '../../models/task.dart';
+import '../../providers/app_return_provider.dart';
 import '../../providers/chat_provider.dart';
 import '../../providers/auth_provider.dart';
 import '../../providers/calendar_provider.dart';
@@ -31,6 +33,7 @@ class ChatPage extends ConsumerStatefulWidget {
 
 class _ChatPageState extends ConsumerState<ChatPage> {
   final _scrollController = ScrollController();
+  bool _owesGreeting = false; // 该问候的时候被别的页面盖着，露出来再说
 
   @override
   void initState() {
@@ -41,6 +44,16 @@ class _ChatPageState extends ConsumerState<ChatPage> {
     });
   }
 
+  @override
+  void didChangeDependencies() {
+    super.didChangeDependencies();
+    if (!TickerMode.valuesOf(context).enabled || !_owesGreeting) return;
+    _owesGreeting = false;
+    WidgetsBinding.instance.addPostFrameCallback((_) {
+      if (mounted) _greet();
+    });
+  }
+
   void _onChatTabSelected() {
     WidgetsBinding.instance.addPostFrameCallback((_) {
       if (mounted) _scrollToBottom();
@@ -57,10 +70,27 @@ class _ChatPageState extends ConsumerState<ChatPage> {
   Future<void> _onPageOpen() async {
     final chat = ref.read(chatProvider.notifier);
     await chat.loadHistory(refresh: true);
+    if (!mounted) return;
 
     // 触发日历同步
     ref.read(calendarProvider.notifier).syncFromChat();
 
+    await _greet();
+  }
+
+  // 从后台切回来：先取最新的记录，再和重新打开时一样看该不该问候、出卡片
+  Future<void> _onReturn() async {
+    await ref.read(chatProvider.notifier).refresh();
+    if (mounted) await _greet();
+  }
+
+  Future<void> _greet() async {
+    // 被任务详情这些页面盖着：用户看不到，等回到聊天页再说
+    if (!TickerMode.valuesOf(context).enabled) {
+      _owesGreeting = true;
+      return;
+    }
+
     // 三段式时间感知问候
     await _checkAndSendGreeting();
 
@@ -83,7 +113,6 @@ class _ChatPageState extends ConsumerState<ChatPage> {
       said: (key) => prefs.getBool(key) ?? false,
     );
     if (due == null) return;
-    await prefs.setBool(due.key, true);
     final String text;
     switch (due.kind) {
       case Greeting.evening:
@@ -91,10 +120,21 @@ class _ChatPageState extends ConsumerState<ChatPage> {
       case Greeting.progress:
         text = progressGreeting(l);
       case Greeting.morning:
-        final tasks = await ApiService().getTodayTasks();
+        final List<Task> tasks;
+        try {
+          tasks = await ApiService().getTodayTasks();
+        } catch (e) {
+          debugPrint('早上的问候没取到今天的任务: $e');
+          return; // 没说成，不算说过
+        }
         text = tasks.isEmpty ? morningEmptyGreeting(l) : morningGreeting(l, tasks);
     }
-    if (chat.mounted) chat.addProactiveGreeting(text); // 等的时候换了账户，就不说了
+    // 等的时候换了账户，就不说了；另一次已经说过的，也不再说
+    if (!chat.mounted || (prefs.getBool(due.keys.first) ?? false)) return;
+    for (final key in due.keys) {
+      prefs.setBool(key, true); // ignore: discarded_futures
+    }
+    chat.addProactiveGreeting(text);
   }
 
   /// 加载插件每日卡片：先刷新插件列表，有每日卡片插件才请求，同一天只显示一次
@@ -138,6 +178,7 @@ class _ChatPageState extends ConsumerState<ChatPage> {
 
   @override
   Widget build(BuildContext context) {
+    ref.listen<int>(appReturnsProvider, (_, __) => _onReturn());
     final chatState = ref.watch(chatProvider);
     final voiceEnabled = ref.watch(voiceReplyProvider);
     final user = ref.watch(authProvider).user;
diff --git a/frontend/lib/pages/chat/greetings.dart b/frontend/lib/pages/chat/greetings.dart
index 8f67c3a6..031bfd28 100644
--- a/frontend/lib/pages/chat/greetings.dart
+++ b/frontend/lib/pages/chat/greetings.dart
@@ -4,9 +4,9 @@ import '../../models/task.dart';
 
 enum Greeting { morning, progress, evening }
 
-/// 这时候打开聊天页该说哪一句，没有就是 null。key 用来记「今天说过了」，said 查它说过没有。
+/// 这时候打开聊天页该说哪一句，没有就是 null。keys 用来记「说过了」，said 查记过没有。
 /// 网页的 greeting.ts 是同样的规则
-({Greeting kind, String key})? dueGreeting(
+({Greeting kind, List<String> keys})? dueGreeting(
   DateTime now, {
   required String morning,
   required String night,
@@ -20,10 +20,10 @@ enum Greeting { morning, progress, evening }
   final day = now.toIso8601String().substring(0, 10);
   final dayKey = 'day_greeting_$day', nightKey = 'night_greeting_$day';
   // 过了晚间总结的时间，不再补「早上好」
-  if (minutes >= end) return said(nightKey) ? null : (kind: Greeting.evening, key: nightKey);
-  if (!said(dayKey)) return (kind: Greeting.morning, key: dayKey);
-  final progressKey = 'progress_greeting_${day}_${now.hour ~/ 2}'; // 每两小时最多一次
-  return said(nightKey) || said(progressKey) ? null : (kind: Greeting.progress, key: progressKey);
+  if (minutes >= end) return said(nightKey) ? null : (kind: Greeting.evening, keys: [nightKey]);
+  final progressKey = 'progress_greeting_${day}_${now.hour ~/ 2}'; // 每两小时最多一次，刚说过「早上好」的也算
+  if (!said(dayKey)) return (kind: Greeting.morning, keys: [dayKey, progressKey]);
+  return said(nightKey) || said(progressKey) ? null : (kind: Greeting.progress, keys: [progressKey]);
 }
 
 int _minutesOf(String time) {
diff --git a/frontend/lib/pages/onboarding/onboarding_page.dart b/frontend/lib/pages/onboarding/onboarding_page.dart
index e5c21f0b..b1fbd5f6 100644
--- a/frontend/lib/pages/onboarding/onboarding_page.dart
+++ b/frontend/lib/pages/onboarding/onboarding_page.dart
@@ -1,4 +1,3 @@
-import 'package:flutter/foundation.dart';
 import 'package:flutter/material.dart';
 import 'package:flutter_riverpod/flutter_riverpod.dart';
 import 'package:go_router/go_router.dart';
@@ -248,7 +247,7 @@ class _OnboardingPageState extends ConsumerState<OnboardingPage> {
   }
 
   Future<void> _requestCalendarPermission() async {
-    final status = await calendarPermissionFor(defaultTargetPlatform).request();
+    final status = await calendarPermission.request();
     Usage.permission('calendar', status.isGranted);
     setState(() => _calendarPermissionGranted = status.isGranted);
   }
diff --git a/frontend/lib/pages/plugins/plugin_ask_page.dart b/frontend/lib/pages/plugins/plugin_ask_page.dart
index 2990cfcd..09513867 100644
--- a/frontend/lib/pages/plugins/plugin_ask_page.dart
+++ b/frontend/lib/pages/plugins/plugin_ask_page.dart
@@ -27,6 +27,7 @@ class PluginAskPage extends ConsumerStatefulWidget {
 class _PluginAskPageState extends ConsumerState<PluginAskPage> {
   final _scrollController = ScrollController();
   bool _answered = false;
+  bool _unsure = false; // 回的那句断在半路，不知道记没记上：先照没记上的重新问
   bool _listed = false; // 插件列表取成功过；一次都还没取回来时，转圈或者显示取失败
 
   @override
@@ -65,7 +66,18 @@ class _PluginAskPageState extends ConsumerState<PluginAskPage> {
       final messages = chat.messages;
       final i = messages.lastIndexWhere((m) => m.isUser);
       final answering = i > 0 && messages[i - 1].isAsked;
-      if (answering) setState(() => _answered = false);
+      if (answering) {
+        setState(() {
+          _answered = false;
+          _unsure = true;
+        });
+      }
+    });
+    // 切回来取到了回答：其实记好了，不再问
+    ref.listen<String?>(chatProvider.select((s) => s.error), (before, now) {
+      if (!_unsure || before == null || now != null) return;
+      _unsure = false;
+      if (ref.read(chatProvider).lastAnswered) setState(() => _answered = true);
     });
 
     final state = ref.watch(pluginsProvider);
diff --git a/frontend/lib/providers/app_return_provider.dart b/frontend/lib/providers/app_return_provider.dart
new file mode 100644
index 00000000..a1e4db15
--- /dev/null
+++ b/frontend/lib/providers/app_return_provider.dart
@@ -0,0 +1,5 @@
+import 'package:flutter_riverpod/flutter_riverpod.dart';
+
+/// 真的切走过再切回来（切到别的应用、回桌面、锁屏），而且确认还是同一个人登录着，就加一。
+/// 点数、聊天记录、系统日历和提醒由 main.dart 重取；正打开的页面看着它，各自重取自己的
+final appReturnsProvider = StateProvider<int>((_) => 0);
diff --git a/frontend/lib/providers/auth_provider.dart b/frontend/lib/providers/auth_provider.dart
index 6e0c6dbe..781696d9 100644
--- a/frontend/lib/providers/auth_provider.dart
+++ b/frontend/lib/providers/auth_provider.dart
@@ -210,17 +210,20 @@ class AuthNotifier extends StateNotifier<AuthState> {
     state = state.copyWith(user: user.copyWith(assistantAvatar: assistantAvatar, userAvatar: userAvatar));
   }
 
-  // 尽力而为地重新取资料；失败就保留现有的
-  Future<void> refreshProfile() async {
+  /// 尽力而为地重新取资料；失败就保留现有的。返回取到没有
+  Future<bool> refreshProfile() async {
     final before = state.user?.id;
     final saves = _settingsSaves;
     try {
       final user = await _fetchMe();
       // 请求途中退出或换了账户、存过设置：这份资料已经过时
-      if (state.user?.id != before || _settingsSaves != saves) return;
+      if (state.user?.id != before || _settingsSaves != saves) return true;
       TestMode.active = user.isTestAccount;
       state = state.copyWith(user: user);
-    } catch (_) {}
+      return true;
+    } catch (_) {
+      return false;
+    }
   }
 
   /// 没存上才抛错。存上了、随后没取到新资料的不算
diff --git a/frontend/lib/providers/calendar_provider.dart b/frontend/lib/providers/calendar_provider.dart
index d9e1ef3a..8dabb4a7 100644
--- a/frontend/lib/providers/calendar_provider.dart
+++ b/frontend/lib/providers/calendar_provider.dart
@@ -48,24 +48,32 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
   CalendarNotifier({
     Future<List<Task>> Function()? fetchUpcoming,
     Future<bool> Function(List<Task>)? syncCalendar,
+    Future<bool> Function(List<Task>)? syncCalendarIfAllowed,
     Future<void> Function(List<Task>)? scheduleReminders,
     Future<void> Function(String date, int taskCount, int status)? reportAck,
     Future<Task> Function(String taskId, bool completed)? setCompletion,
     Future<List<Task>> Function(String date)? fetchDayTasks,
     Future<Map<String, int>> Function(String month)? fetchMarks,
     Future<void> Function(String taskId)? deleteRequest,
-  })  : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
+    DateTime Function() now = DateTime.now,
+  })  : _now = now,
+        _today = _dayOf(now()),
+        _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
         _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
+        _syncCalendarIfAllowed = syncCalendarIfAllowed ?? ((tasks) => CalendarService().syncTasks(tasks, ask: false)),
         _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
         _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
         _setCompletion = setCompletion ?? ApiService().setTaskCompletion,
         _fetchDayTasks = fetchDayTasks ?? ApiService().getTasksByDate,
         _fetchMarks = fetchMarks ?? ApiService().getCalendarMarks,
         _deleteRequest = deleteRequest ?? ApiService().deleteTask,
-        super(CalendarState(selectedDate: DateTime.now()));
+        super(CalendarState(selectedDate: now()));
 
+  final DateTime Function() _now;
+  DateTime _today; // 上次看到的今天
   final Future<List<Task>> Function() _fetchUpcoming;
   final Future<bool> Function(List<Task>) _syncCalendar;
+  final Future<bool> Function(List<Task>) _syncCalendarIfAllowed; // 没给过权限就不写，也不弹
   final Future<void> Function(List<Task>) _scheduleReminders;
   final Future<void> Function(String date, int taskCount, int status) _reportAck;
   final Future<Task> Function(String taskId, bool completed) _setCompletion;
@@ -81,7 +89,18 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
   final _edits = <String, ({int? status, int? doneAt})>{};
 
   /// 打开日历页。各取各的，一个没取到不影响另外两个。marksMonth：页面上月历正显示的月份
-  Future<void> init({DateTime? marksMonth}) => Future.wait([retry(marksMonth: marksMonth), syncTodayIfNeeded()]);
+  Future<void> init({DateTime? marksMonth}) {
+    _followToday();
+    return Future.wait([retry(marksMonth: marksMonth), syncTodayIfNeeded()]);
+  }
+
+  // 过了零点：选中的是「今天」的，换成新的今天
+  void _followToday() {
+    final today = _dayOf(_now());
+    if (today == _today) return;
+    if (_dayOf(state.selectedDate) == _today) state = state.copyWith(selectedDate: today, clearError: true);
+    _today = today;
+  }
 
   Future<void> selectDate(DateTime date) async {
     state = state.copyWith(selectedDate: date, clearError: true);
@@ -155,19 +174,25 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
       Future.wait([loadDateTasks(state.selectedDate, quiet: true), loadMonthMarks(month: marksMonth)]);
 
   /// 打开聊天页、每次回复结束：在后台同步，今天的任务也先取好，切到日历马上看得到
-  Future<void> syncFromChat() => Future.wait([syncTodayIfNeeded(), loadDateTasks(DateTime.now(), quiet: true)]);
+  Future<void> syncFromChat() => Future.wait([syncTodayIfNeeded(), loadDateTasks(_now(), quiet: true)]);
+
+  /// 从后台切回来：不弹权限请求，没给过权限的只排提醒
+  Future<void> comeBack() {
+    _followToday();
+    return syncTodayIfNeeded(ask: false);
+  }
 
   /// 在后台同步一次，没成功也不打扰
-  Future<void> syncTodayIfNeeded() async {
+  Future<void> syncTodayIfNeeded({bool ask = true}) async {
     try {
-      await syncToday();
+      await syncToday(ask: ask);
     } catch (e) {
       debugPrint('同步日历失败: $e');
     }
   }
 
   // 同步今天起 30 天内的所有任务到系统日历，返回同步条数（-1=失败）
-  Future<int> syncToday() async {
+  Future<int> syncToday({bool ask = true}) async {
     // 测试模式：不写系统日历、不排通知，真实日历和提醒不受影响（user/test-account-mode）
     if (TestMode.active) return 0;
     final tasks = await _upcoming();
@@ -175,13 +200,13 @@ class CalendarNotifier extends StateNotifier<CalendarState> {
     final reminders = _runReminders(tasks);
     var success = false;
     try {
-      success = await _syncCalendar(tasks);
+      success = await (ask ? _syncCalendar : _syncCalendarIfAllowed)(tasks);
     } finally {
       await reminders;
     }
 
     if (success) {
-      final today = _dateToStr(DateTime.now());
+      final today = _dateToStr(_now());
       final withTime = tasks.where((t) => t.startTime != null && t.endTime != null).length;
       await _reportAck(today, withTime, 1);
       return withTime;
diff --git a/frontend/lib/providers/chat_provider.dart b/frontend/lib/providers/chat_provider.dart
index e727ea7a..cc5f7eba 100644
--- a/frontend/lib/providers/chat_provider.dart
+++ b/frontend/lib/providers/chat_provider.dart
@@ -42,6 +42,10 @@ class ChatState {
     this.completedReplies = 0,
   });
 
+  /// 最近说的那句有回答了：最后一条是秘书的话，问候和每日卡片不算
+  bool get lastAnswered =>
+      messages.where((m) => !m.isPluginDailyCard && !m.isProactiveGreeting).lastOrNull?.isAssistant ?? false;
+
   // 顶部状态行文案：thinking/ready 由调用方传入本地化字符串，服务端下发的 statusMessage 原样显示
   String headerStatusLabel(String thinking, String ready) =>
       isStreaming ? (statusMessage ?? thinking) : ready;
@@ -94,6 +98,8 @@ class ChatNotifier extends StateNotifier<ChatState> {
   int _asked = 0; // 第几次取最新记录
   int _got = 0; // 用上的是第几次的
   final _later = <ChatMessage>[]; // 正在回复时来的问候、每日卡片：回复完了再加，不插在问题和回答中间
+  bool _behind = false; // 正在回复时切回来的，还没重取：回复完了再取
+  int _said = 0; // 说过几句
 
   /// refresh：取最新的一页并进来；否则取更早的一页接在前面
   Future<void> loadHistory({bool refresh = false}) {
@@ -102,6 +108,33 @@ class ChatNotifier extends StateNotifier<ChatState> {
     return _reload();
   }
 
+  /// 切回来了：悄悄取最新的，没取到就还是原来的，不提示。正在回复时不取，回复完了再取
+  Future<void> refresh() async {
+    if (state.isStreaming) {
+      _behind = true;
+      return;
+    }
+    final asked = _said;
+    try {
+      // App 和聊天页会同时叫，只取一次；等的时候又说过话的，那一份已经旧了，另取
+      await (_refreshing?.said == asked ? _refreshing!.done : _refreshOnce(asked));
+    } catch (e) {
+      debugPrint('切回来重取聊天记录失败: $e');
+      return;
+    }
+    // 断在半路的那句，后来取到了回答：原因过时了
+    if (mounted && !state.isStreaming && state.lastAnswered) state = state.copyWith(clearError: true);
+  }
+
+  ({int said, Future<void> done})? _refreshing;
+  Future<void> _refreshOnce(int asked) {
+    final done = _loadLatest();
+    final mine = _refreshing = (said: asked, done: done);
+    return done.whenComplete(() {
+      if (identical(_refreshing?.done, mine.done)) _refreshing = null;
+    });
+  }
+
   Future<void> _reload() async {
     if (!_loaded) state = state.copyWith(isLoading: true);
     try {
@@ -156,6 +189,7 @@ class ChatNotifier extends StateNotifier<ChatState> {
   Future<void> sendMessage(String content,
       {int inputType = 1, ChatContext? context, String entry = 'chat'}) async {
     if (state.isStreaming) return;
+    _said++;
     state = state.copyWith(
       // 先乐观地添加用户消息
       messages: [
@@ -222,6 +256,9 @@ class ChatNotifier extends StateNotifier<ChatState> {
       completedReplies: state.completedReplies + 1,
     );
     onReplyEnded?.call(outOfCredits: errorCode == 'insufficient_credits');
+    final behind = _behind;
+    _behind = false;
+    if (behind && !finished && !reset) await refresh(); // 切走的时候断的，服务端可能其实回好了
     if (finished || reset) {
       await _reload();
       try {
diff --git a/frontend/lib/services/api_service.dart b/frontend/lib/services/api_service.dart
index d514daba..73d98ef3 100644
--- a/frontend/lib/services/api_service.dart
+++ b/frontend/lib/services/api_service.dart
@@ -1,3 +1,4 @@
+import 'dart:async';
 import 'dart:convert';
 import 'package:dio/dio.dart';
 import 'package:flutter_secure_storage/flutter_secure_storage.dart';
@@ -524,9 +525,17 @@ class ApiService implements BillingApi {
   // entry：在哪里说的，chat、calendar_inline、task_inline、plugin_ask，只用于使用统计
   Stream<Map<String, dynamic>> sendMessage(String content,
       {int inputType = 1, ChatContext? context, String entry = 'chat'}) async* {
+    // 服务端每 2 秒有一次心跳。一连 30 秒什么都没收到，是连接断了却没人说（切走太久、换了网络）：当成断了，不一直转圈。
+    // 数的是自己醒着的次数，不看钟：切到后台时计时停着，回来不会一下子算超时
+    final gone = CancelToken();
+    var silent = 0;
+    late Timer watch;
+    void wait() => watch = Timer(const Duration(seconds: 5), () => ++silent < 6 ? wait() : gone.cancel());
+    wait();
     try {
       final response = await _dio.post<ResponseBody>(
         '/chat/messages',
+        cancelToken: gone,
         data: {
           'content': content,
           'inputType': inputType,
@@ -536,7 +545,7 @@ class ApiService implements BillingApi {
         options: Options(
           headers: {'Accept': 'text/event-stream'},
           responseType: ResponseType.stream,
-          // 不限时：切到后台超过时限再回来，计时器会先到点，正在收的回复就断了
+          // 不用它的限时：切到后台超过时限再回来，计时器会先到点，正在收的回复就断了。见上面的 silent
           receiveTimeout: Duration.zero,
           extra: {'accountEpoch': _accountEpoch},
         ),
@@ -545,6 +554,7 @@ class ApiService implements BillingApi {
       String buffer = '';
       // 一个字可能被切在前后两段里，要连着解码
       await for (final text in utf8.decoder.bind(response.data!.stream)) {
+        silent = 0;
         buffer += text;
         while (buffer.contains('\n\n')) {
           final idx = buffer.indexOf('\n\n');
@@ -553,6 +563,7 @@ class ApiService implements BillingApi {
           if (line.startsWith('data: ')) {
             try {
               final data = jsonDecode(line.substring(6)) as Map<String, dynamic>;
+              if (data['type'] == 'done' || data['type'] == 'error') watch.cancel(); // 有结果了，不用再数
               yield data;
             } catch (_) {}
           }
@@ -564,6 +575,8 @@ class ApiService implements BillingApi {
         return;
       }
       rethrow;
+    } finally {
+      watch.cancel();
     }
   }
 
diff --git a/frontend/lib/services/calendar_permission.dart b/frontend/lib/services/calendar_permission.dart
index 539ff668..75f1b7bf 100644
--- a/frontend/lib/services/calendar_permission.dart
+++ b/frontend/lib/services/calendar_permission.dart
@@ -1,6 +1,4 @@
-import 'package:flutter/foundation.dart';
 import 'package:permission_handler/permission_handler.dart';
 
-// iOS 同步要读取并删除本 App 写过的旧事件，只能申请完整访问；Android 申请写日历权限，同步时会一并申请读取
-Permission calendarPermissionFor(TargetPlatform platform) =>
-    platform == TargetPlatform.iOS ? Permission.calendarFullAccess : Permission.calendarWriteOnly;
+/// 同步要先读出、删掉本 App 写过的旧事件，所以读和写都要：iOS 是「完整访问」，安卓是读、写两项一起申请
+const calendarPermission = Permission.calendarFullAccess;
diff --git a/frontend/lib/services/calendar_service.dart b/frontend/lib/services/calendar_service.dart
index 189d04e8..88392d41 100644
--- a/frontend/lib/services/calendar_service.dart
+++ b/frontend/lib/services/calendar_service.dart
@@ -1,6 +1,8 @@
 import 'package:flutter/services.dart';
+import 'package:permission_handler/permission_handler.dart';
 import '../models/task.dart';
 import 'analytics/usage.dart';
+import 'calendar_permission.dart';
 
 class CalendarService {
   static final CalendarService _instance = CalendarService._internal();
@@ -9,12 +11,9 @@ class CalendarService {
 
   static const _channel = MethodChannel('com.example.mysecretary/calendar');
 
-  Future<bool> requestPermission() async => true; // 权限在 syncTasks 里按需弹
-
-  Future<bool> hasPermission() async => true;
-
-  // 同步今天起 30 天内有时间的任务到系统日历
-  Future<bool> syncTasks(List<Task> tasks) async {
+  // 同步今天起 30 天内有时间的任务到系统日历；没给过权限的会弹出来问（ask 为假时不弹，也不写）
+  Future<bool> syncTasks(List<Task> tasks, {bool ask = true}) async {
+    if (!ask && !await calendarPermission.isGranted) return false;
     final now = DateTime.now();
     final today = DateTime(now.year, now.month, now.day);
     final rangeEnd = today.add(const Duration(days: 31));
@@ -49,9 +48,4 @@ class CalendarService {
       return false;
     }
   }
-
-  // 兼容旧调用
-  Future<bool> syncTodayTasks(List<Task> tasks, String date) async {
-    return syncTasks(tasks);
-  }
 }
```

- [ ] **步骤 4：全部通过**

运行：`cd frontend && flutter test --no-pub`，再 `dart analyze .`

预期：手机 1668 条通过，规范检查没有新的提示。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "从后台切回来，看得到的内容、系统日历和提醒都是新的；安卓日历权限读写一起要"
```

### Task 11：文档（tasks.md 5.1）

**文件：**
- 修改：`docs/architecture.md`
- 修改：`openspec/changes/fix-app-rough-edges/design.md`
- 修改：`openspec/changes/fix-app-rough-edges/proposal.md`
- 修改：`openspec/changes/fix-app-rough-edges/specs/calendar/sync/spec.md`
- 修改：`openspec/changes/fix-app-rough-edges/specs/chat/app-conversation/spec.md`
- 修改：`openspec/changes/fix-app-rough-edges/specs/chat/assistant-behavior/spec.md`
- 修改：`openspec/changes/fix-app-rough-edges/tasks.md`
- 修改：`openspec/config.yaml`
- 修改：`openspec/design.md`

这个变更自己的 `proposal.md`、`design.md`、`specs/`、`tasks.md` 已经和这份计划一起提交，这里只改基线文档。

- [ ] **步骤 1：改 `openspec/design.md`、`openspec/config.yaml`、`docs/architecture.md`**

```diff
diff --git a/docs/architecture.md b/docs/architecture.md
index 031ae549..b5f4c418 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -165,7 +165,7 @@ sequenceDiagram
 
 ```
 frontend/lib/
-├── main.dart             路由、主题；路由守卫：未登录去登录页，协议有新版本去重新确认页
+├── main.dart             路由、主题；路由守卫：没登录去登录页，登录还在但没连上去「连不上」页，协议有新版本去重新确认页
 ├── config/app_config.dart  apiBaseUrl（可用 --dart-define 覆盖）、alipaySandbox
 ├── pages/                login / register / forgot_password / onboarding / chat / calendar /
 │                         task_detail / billing / settings / about / feedback / legal
diff --git a/openspec/config.yaml b/openspec/config.yaml
index fe9a0db3..556d8434 100644
--- a/openspec/config.yaml
+++ b/openspec/config.yaml
@@ -5,7 +5,7 @@ context: |
   产品：「我的秘书」（英文名 mysecretary，智能日程助手），面向个人用户的 AI 私人秘书，有手机 App 和网页版，两边用同一套账号、同一段对话，方向是功能一致；现在各有什么见 openspec/prd.md 的平台表。
     - 用户用自然语言描述想做的事，LLM 把年/月/周/日四级任务逐级拆解成具体日程。
     - 聊天是任务内容的唯一编辑入口（聊天页，以及日历页、任务详情页底部的内嵌聊天框，三处共用同一段对话）；日历页和任务详情页上手动只能做两件事：勾选日级任务的完成状态、删除日级任务（删除记入撤销历史，对话里说「撤销上一次修改」可恢复），其余只读。
-    - 服务端每晚（02:00 上海时区）批量排期；手机 App 在打开聊天页、每条 AI 回复结束、日历页初始化时，把今天起 30 天内有具体时间的日程同步到系统日历，并在 Android 和 iOS 上为这些任务安排到点的本地通知（不经过服务端）；用户勾选日级任务完成状态之后也会重新安排通知，但不重写系统日历；用户在页面上删除日级任务之后会做一次完整同步（重写系统日历、重排通知）；不做服务端推送。
+    - 服务端每晚（02:00 上海时区）批量排期；手机 App 在打开聊天页、每条 AI 回复结束、打开日历页、从后台切回来时（这一次只在给过日历权限时写，不弹窗），把今天起 30 天内有具体时间的日程同步到系统日历，并在 Android 和 iOS 上为这些任务安排到点的本地通知（不经过服务端）；用户勾选日级任务完成状态之后也会重新安排通知，但不重写系统日历；用户在页面上删除日级任务之后会做一次完整同步（重写系统日历、重排通知）；不做服务端推送。
     - 计费按点数：按回复的输出 token 扣点；联网搜索（可选，配置了 Tavily 密钥才有）每次成功搜索另扣固定点数（快档 15、深档 30，可配置）；注册赠点，套餐充值（Android 用支付宝 App 支付；iOS 保留苹果内购代码，支付宝入口显示"暂未开放"）。
 
   技术栈：
diff --git a/openspec/design.md b/openspec/design.md
index a077e189..8fc47ca8 100644
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -85,7 +85,7 @@
 | 2 | 日历 | `calendar_month_outlined` / `calendar_month` | `/calendar` |
 | 3 | 我的 | `person_outline` / `person` | `/settings` |
 
-路由守卫（`main.dart`）：未登录只能打开登录、注册、找回密码和两份协议，其余一律回 `/login`；已登录但本机同意的协议版本和已知最新版本不同，跳 `/legal/reconfirm`。另外，新用户注册或登录成功后由登录页和注册页直接跳到 `/onboarding`（不是守卫规则）。
+路由守卫（`main.dart`）：未登录只能打开登录、注册、找回密码和两份协议，别的都回 `/login`；打开 App 时没连上、本机的登录还在的，停在 `/offline`，连上以后接着去原来要去的地方；已登录但本机同意的协议版本和已知最新版本不同，跳 `/legal/reconfirm`。另外，新用户注册或登录成功后由登录页和注册页直接跳到 `/onboarding`（不是守卫规则）。
 
 测试模式下（`user/test-account-mode`），所有登录后的页面顶部有一条常驻横条（`widgets/test_mode_banner.dart`，放在 `MaterialApp.router` 的 `builder` 里，所以 `ShellRoute` 之外的二级页也有），颜色用 `warningSoft`、`warning`、`textPrimary`、`primary`，不新增令牌。
 
@@ -96,6 +96,7 @@
 | `/login` | 登录页 | 未登录时的默认落点；退出登录后 | 邮箱和密码登录（开了两步验证的账号再输一次 6 位验证码），右上角切换语言 |
 | `/register` | 注册页 | 登录页的「注册账号」 | 邮箱验证码、昵称、密码注册 |
 | `/forgot-password` | 重置密码页 | 登录页的「忘记密码」 | 邮箱验证码重置密码 |
+| `/offline` | 连不上页 | 打开 App 时没连上，本机的登录还在 | 写明原因和登录还在，点「重试」或切回 App 时再连；用着用着断网不到这里 |
 | `/onboarding` | 基础设置（引导） | 新用户登录或注册成功后 | 依次设置时区、问候时间、睡眠和工作时段、日历同步权限、任务提醒 |
 | `/chat` | 聊天页 | 标签 1；App 的默认初始页 | 和秘书对话、管理任务；余额不足时显示横幅 |
 | `/calendar` | 日历页 | 标签 2 | 月视图打点、查看、勾选完成和向左滑动删除日级任务；底部常驻内嵌聊天框（输入条 + 向上展开面板，带页面上下文） |
@@ -142,14 +143,21 @@
 - **任务卡片**：助手回复里以 `·` 开头的行渲染成任务卡片，`· 任务名 · 时间` 用第二个 `·` 拆开标题和时间（`pages/chat/widgets/message_bubble.dart`）。这是前后端的共同约定，后端提示词里的回复格式规则见 `chat/assistant-behavior`，不能只改一边。
 - **回复里不用 Markdown**：提示词的「禁止」节明确不许表格、标题、加粗、斜体（`backend/src/chat/prompts/system-prompt.zh.ts`、`system-prompt.en.ts`）。
 - **问候气泡**：本地生成的问候在气泡上方带「智能问候」标签（`message_bubble.dart`），规则见 `chat/assistant-behavior`。
+- **没得到回答**：原因写在那句话正下面，靠右，`caption` 字号、`danger` 色，再说一句就收起来；聊天记录取不到时同样一行，靠左，带「重试」（`pages/chat/widgets/chat_message_list.dart`）。点数不足的只出横幅。规则见 `chat/app-conversation`。
+- **只在手机上的消息**：问候、每日卡片、没发出去的话，重取记录时留在原处（`providers/chat_merge.dart`，和网页 `web/src/chat/merge.ts` 同一套规则，改一边要改另一边）。
 - **按住说话**：用指针按下和抬起判断（`pages/chat/widgets/voice_mic_button.dart`）；识别出的文字实时进输入框，松开后留在输入框，点发送才发出；上滑进入取消态，按钮变危险色。完整规则见 `voice/input`。
 
+## 4a. 取不到、切回来
+
+- **日历页**：还在取的转圈；没取到的写原因和「重试」，以前取到过的留着、原因写在列表上面；服务端说没有才写「暂无安排」（`task/hierarchy`）。
+- **从后台切回来**：看得到的内容悄悄重取，不闪、不提示；只拉下通知栏的不算（`main.dart` 和 `providers/app_return_provider.dart`，规则见 `chat/app-conversation`）。
+
 ## 4b. 内嵌聊天框约定
 
 规格见 `chat/inline-chat`、`chat/page-context`。
 
 - **位置与布局**：日历页和任务详情页底部各有一个常驻的 `InlineChat` 组件，页面用 `Column[Expanded(内容区), 面板, 输入条]` 纵向布局，面板展开时内容区自然收缩（`frontend/lib/pages/chat/widgets/inline_chat.dart`）。
-- **输入条**：与聊天页结构相同（麦克风键、输入框、发送键），占位文字因页面而异（日历页「跟秘书说说这一天…」，详情页「跟秘书说说这条任务…」）；发送时带上「用户此刻正在看」的上下文（日历页传选中日期，详情页传任务编号）（`chat/page-context`）。
+- **输入条**：与聊天页结构相同（麦克风键、输入框、发送键），占位文字因页面而异（日历页「跟秘书说说这一天…」，详情页「跟秘书说说这条任务…」）；没发出去的字，日历页和聊天页是同一份，切走再回来还在；发送时带上「用户此刻正在看」的上下文（日历页传选中日期，详情页传任务编号）（`chat/page-context`）。
 - **把手**：输入条正上方有一条 36×4px 的灰色圆角细条，点一下切换面板展开/收起，展开时点把手或面板头部的收起按钮都可以收起；发送消息时面板自动展开；每次进入页面默认收起。
 - **面板**：高度固定为可用高度的一半（键盘弹出时内容区变矮，面板跟着变矮）；面板头部有助手头像、状态文字、朗读开关、收起按钮；面板正文是与聊天页同一段历史的 `ChatMessageList`（`frontend/lib/pages/chat/widgets/chat_message_list.dart`）。
 - **能力**：四处聊天框（聊天页、日历页、详情页、提问页）共用同一份 `chatProvider`，同一段 `chat_messages`，全部聊天能力一致（流式回复、语音输入、回复朗读、任务卡片、余额不足提示）。
```

- [ ] **步骤 2：检查没有旧说法**

运行：`grep -rn "其余一律回\|日历页初始化时\|未登录去登录页" openspec/design.md openspec/config.yaml docs/architecture.md`（预期没有输出）；`openspec validate fix-app-rough-edges --strict`（预期 valid，会带一条 `chat/llm-tools` 归档顺序的提示，正常）

- [ ] **步骤 3：勾上 `tasks.md` 的 5.1，提交**

```bash
git commit -m "文档：连不上页、切回来重取、日历取不到时的样子"
```

### Task 12：模拟器连真实后端走一遍（tasks.md 5.2，主会话做）

- [ ] **步骤 1：** 本机起真实后端和登录服务，iPhone 模拟器装这一版，照 `tasks.md` 5.2 逐项走，记下结果。
- [ ] **步骤 2：** 对照 design.md 线框编号 1 到 5、`mockups/offline.html` 编号 6 到 9，浅色和深色、中文和英文。
- [ ] **步骤 3：** 结果写进 `tasks.md`，提交。
