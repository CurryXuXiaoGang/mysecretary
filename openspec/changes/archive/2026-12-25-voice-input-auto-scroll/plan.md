# 语音输入框自动滚到最新一行 实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 或 superpowers:executing-plans 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，`tasks.md` 里对应的复选框也要勾上。

**目标：** 按住说话时，识别文字超过 4 行后，输入框自动滚到最新识别的那一行；松手后停在末尾，用户可以自己往上翻。

**架构：** 聊天页、日历页、任务详情页共用 `ChatComposer`，只改这一处。给它的 `TextField` 配一个自己的 `ScrollController`。程序写进输入框的文字都经过 `_setInputText`，在这里写完文字后，等这一帧排完版，再直接跳到最底。用户自己打字不经过这个方法，所以不受影响。

**技术栈：** Flutter 3.47.2（Dart 3.13）、Riverpod、flutter_test。不加依赖。

**规格：** `openspec/changes/voice-input-auto-scroll/` 下的 `proposal.md`、`design.md`、`specs/voice/input/spec.md` 和 `tasks.md`，执行者要一起读。计划放在变更目录里而不是 `docs/superpowers/plans/`，沿用本仓库的做法。

## 全局约束

- **先写测试，看着它因为缺功能而失败，再写实现**。实现已经有了、加上就会通过的测试，要临时去掉对应的实现，看到它失败，再恢复。
- **只改两个文件**：`frontend/lib/pages/chat/widgets/chat_composer.dart` 和 `frontend/test/chat_composer_test.dart`。不改后端、接口、界面文案、配置和依赖，也不改 `openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`。
- **输入框的外观和已有行为不变**：`minLines: 1`、`maxLines: 4`、录音期间只读，尺寸、颜色、字号、占位文字都不动。
- **录音期间不能让输入框获得焦点**，否则一松手键盘就会弹出来。
- **滚动用 `jumpTo`，不用 `animateTo`**：识别结果变得很快，动画会互相打断、看起来在抖。
- **注释**用中文，只写为什么这样做。
- **命令**都从仓库根目录执行，所以前端命令写成 `(cd frontend && …)`。工作区路径带中文，`flutter analyze` 会崩，静态检查用 `dart analyze lib test`。前端测试不要和后端测试同时跑。
- **提交**：每个任务提交一次，信息用中文，以 `语音输入：` 开头。推送和开 PR 之前先问用户；PR 由用户自己合并。

## 要改的文件

| 文件 | 动作 | 内容 |
|---|---|---|
| `frontend/lib/pages/chat/widgets/chat_composer.dart` | 修改 | 输入框的滚动控制器；写入文字后滚到底 |
| `frontend/test/chat_composer_test.dart` | 修改 | 新增 3 个辅助函数和 6 条测试，其中 2 条在 Android 和 iOS 上各跑一遍，所以用例数加 8 |

## 和 tasks.md 的对应

| 计划 | tasks.md |
|---|---|
| Task 0 | （无，准备工作） |
| Task 1 | 1.1、1.2 |
| Task 2 | 1.3、1.4 |
| Task 3 | 2.1、2.2 |
| Task 4 | 2.3（需要用户在手机上操作） |

## 这份计划验证过什么

下面的代码在仓库外的一份 `frontend/` 临时副本里实际跑过，仓库本身没有动：

| | 改之前 | 改之后 |
|---|---|---|
| `chat_composer_test.dart` | 13 个用例通过 | 21 个用例通过 |
| 前端全部测试 | 841 个用例通过 | 849 个用例通过 |
| `dart analyze lib test` | 85 条提示 | 85 条提示，上面两个文件里没有 |

也确认了这些测试能抓到问题：去掉滚动、不等排版就滚、改成动画，这三种改法各有 7 个用例失败；去掉 `hasClients` 判断，「识别文字刚到就离开页面」会失败。

---

### Task 0：准备

**文件：** 不改代码。

- [ ] **步骤 1：装依赖，确认现有测试通过**

```bash
(cd frontend && flutter pub get --offline --enforce-lockfile && flutter test test/chat_composer_test.dart)
```

预期：`All tests passed!`，13 个用例。如果提示本机缓存里缺包，去掉 `--offline` 再跑。

- [ ] **步骤 2：提交变更文档**

```bash
git add openspec/changes/voice-input-auto-scroll
git commit -m "语音输入：自动滚到最新一行的提案、规格、设计、任务和计划"
```

---

### Task 1：识别文字变化后滚到最后一行（tasks.md 1.1、1.2）

分两轮，每轮都先红后绿：先让输入框滚起来，再处理「轮到滚动时输入框已经拆掉」。

**文件：**
- 修改：`frontend/lib/pages/chat/widgets/chat_composer.dart`（第 50、78、138–140、192 行）
- 测试：`frontend/test/chat_composer_test.dart`（第 80、264 行之后）

**接口：**
- 用到：已有的 `_setInputText(String text)`，实时文字、最终文字、取消后恢复的文字都经过它；测试里已有的 `pumpComposer`、`holdMic`、`advance`、`field`、`connector`。
- 产出：三个测试辅助函数，Task 2 要用：`ScrollPosition inputScroll(WidgetTester tester)`、`void expectInputAtEnd(WidgetTester tester)`、`Future<void> recognize(WidgetTester tester, int count)`。

- [ ] **步骤 1：写滚动的测试**

在 `frontend/test/chat_composer_test.dart` 第 80 行（`IconButton sendButton(...)`）后面加：

```dart
  // 输入框内部的滚动位置：pixels 是现在滚到哪，maxScrollExtent 是最底
  ScrollPosition inputScroll(WidgetTester tester) =>
      tester.state<ScrollableState>(find.descendant(of: input, matching: find.byType(Scrollable))).position;
  void expectInputAtEnd(WidgetTester tester) {
    final scroll = inputScroll(tester);
    expect(scroll.maxScrollExtent, greaterThan(0), reason: '文字要超过 4 行，这条断言才有意义');
    expect(scroll.pixels, scroll.maxScrollExtent);
  }
```

在 `group('语音输入', …)` 的最后一条测试「没有麦克风权限：提示，输入框不变」后面、这个 group 结束之前加：

```dart

    // 服务端推来 count 个字的中间结果，整段替换上一次的
    Future<void> recognize(WidgetTester tester, int count) async {
      connector.connections.single.serverSends(VoicePartial(0, '说' * count));
      await advance(tester);
    }

    testWidgets('说得超过 4 行：识别文字每变一次，输入框都滚到最后一行', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      expectInputAtEnd(tester);
      final before = inputScroll(tester).pixels;

      await recognize(tester, 450);
      expectInputAtEnd(tester);
      expect(inputScroll(tester).pixels, greaterThan(before));

      await gesture.up();
      await advance(tester);
    }, variant: const TargetPlatformVariant({TargetPlatform.android, TargetPlatform.iOS}));
```

- [ ] **步骤 2：跑这条测试，确认失败**

```bash
(cd frontend && flutter test test/chat_composer_test.dart --plain-name '说得超过 4 行')
```

预期：Android 和 iOS 各失败一次，报 `Expected: <92.0>`、`Actual: <0.0>`，也就是内容可以往下滚 92，输入框却停在最上面。

- [ ] **步骤 3：写刚好让它通过的实现**

改 `frontend/lib/pages/chat/widgets/chat_composer.dart`，一共四处，只加不删。这一步先不要判断输入框还在不在，那个判断要等步骤 5 的测试失败之后再加。

```diff
@@ 第 50 行，State 的字段
   final _textController = TextEditingController();
+  final _inputScrollController = ScrollController();
   final _draft = VoiceDraft();
@@ 第 78 行，dispose()
     _textController.dispose();
+    _inputScrollController.dispose();
     super.dispose();
@@ 第 138 行，_setInputText()
+  // 程序写进去的文字，输入框不会自己滚过去（获得焦点、用户打字时才会），所以写完要手动滚到最后一行。
+  // 等这一帧排完版才知道新的最底在哪；识别结果变得很快，直接跳过去，不做动画
   void _setInputText(String text) {
     _textController.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
+    WidgetsBinding.instance.addPostFrameCallback((_) {
+      _inputScrollController.jumpTo(_inputScrollController.position.maxScrollExtent);
+    });
   }
@@ 第 192 行，TextField 的参数
                   controller: _textController,
+                  scrollController: _inputScrollController,
                   enabled: !isInputDisabled,
```

- [ ] **步骤 4：跑整个测试文件，确认通过**

```bash
(cd frontend && flutter test test/chat_composer_test.dart)
```

预期：`All tests passed!`，15 个用例。

- [ ] **步骤 5：写离开页面的测试**

接在刚才那条测试后面加：

```dart

    testWidgets('识别文字刚到就离开页面：不出错', (tester) async {
      await pumpComposer(tester);
      await holdMic(tester);

      connector.connections.single.serverSends(VoicePartial(0, '说' * 300));
      await tester.pumpWidget(const SizedBox());

      expect(tester.takeException(), isNull);
    });
```

- [ ] **步骤 6：跑这条测试，确认失败**

```bash
(cd frontend && flutter test test/chat_composer_test.dart --plain-name '识别文字刚到就离开页面')
```

预期：失败，`Actual` 里有 `ScrollController not attached to any scroll views.`。识别文字刚到、用户就离开页面，轮到滚动的时候输入框已经拆掉了。

- [ ] **步骤 7：加上判断**

```diff
     WidgetsBinding.instance.addPostFrameCallback((_) {
+      if (!_inputScrollController.hasClients) return;
       _inputScrollController.jumpTo(_inputScrollController.position.maxScrollExtent);
     });
```

- [ ] **步骤 8：跑整个测试文件，确认通过**

```bash
(cd frontend && flutter test test/chat_composer_test.dart)
```

预期：`All tests passed!`，16 个用例。

- [ ] **步骤 9：勾掉 `tasks.md` 的 1.1、1.2，提交**

```bash
git add frontend/lib/pages/chat/widgets/chat_composer.dart frontend/test/chat_composer_test.dart openspec/changes/voice-input-auto-scroll
git commit -m "语音输入：识别文字超过 4 行时，输入框自动滚到最新一行"
```

---

### Task 2：补齐其余场景的测试（tasks.md 1.3、1.4）

实现已经在 Task 1 里，所以这些测试加上就会通过。为了确认它们真能抓到问题，步骤 3 临时去掉滚动，看着它们失败，再恢复。

**文件：**
- 测试：`frontend/test/chat_composer_test.dart`（接在 Task 1 新增的测试后面）
- `frontend/lib/pages/chat/widgets/chat_composer.dart` 只在步骤 3 临时改一行，提交时必须和原来一样

**接口：**
- 用到：Task 1 的 `inputScroll`、`expectInputAtEnd`、`recognize`；已有的 `pumpComposer`、`holdMic`、`advance`、`field`、`input`、`connector`。
- 产出：无。

- [ ] **步骤 1：加识别结果被改写、松手、取消的测试**

```dart

    testWidgets('识别结果被改写：变短、变长都停在最后一行，短到不足 4 行也不出错', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      for (final count in [450, 300, 400]) {
        await recognize(tester, count);
        expectInputAtEnd(tester);
      }
      await recognize(tester, 1);
      expect(inputScroll(tester).pixels, 0);

      await gesture.up();
      await advance(tester);
    }, variant: const TargetPlatformVariant({TargetPlatform.android, TargetPlatform.iOS}));

    testWidgets('松开后停在最后一行，之后自己往上翻不会被拉回去', (tester) async {
      await pumpComposer(tester);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      await gesture.up();
      await advance(tester, 4);
      connector.connections.single.serverSends(VoiceDone('说' * 400, 'stop'));
      await advance(tester, 2);
      expect(field(tester).controller!.text, hasLength(400));
      expectInputAtEnd(tester);

      await tester.drag(input, const Offset(0, 60));
      await tester.pump(const Duration(seconds: 2));
      expect(inputScroll(tester).pixels, lessThan(inputScroll(tester).maxScrollExtent));
    });

    testWidgets('原来就有很长的文字，说话后上滑取消：回到原来的文字，停在末尾', (tester) async {
      await pumpComposer(tester);
      await tester.enterText(input, '原' * 250);

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 200);
      expectInputAtEnd(tester);
      await gesture.moveBy(const Offset(0, -120));
      await advance(tester);
      // 先拖回最上面。不拖的话，文字变短时输入框会自己收到末尾，取消后没滚也测不出来
      await tester.drag(input, const Offset(0, 300));
      await advance(tester);
      expect(inputScroll(tester).pixels, 0);
      await gesture.up();
      await advance(tester, 2);

      expect(field(tester).controller!.text, '原' * 250);
      expectInputAtEnd(tester);
    });
```

- [ ] **步骤 2：加内嵌聊天框的测试**

日历页和详情页用的 `InlineChat` 没有留替换录音的入口，测试里没法对它模拟说话。所以这里直接测 `ChatComposer`，传入 `InlineChat` 会传的那几个参数；真正的日历页在 Task 4 里用手机看。

```dart

    testWidgets('日历页和详情页的用法（自己的占位文字、带页面上下文）：同样滚到最后一行', (tester) async {
      await pumpComposer(
        tester,
        hintText: '跟秘书说说这一天…',
        contextBuilder: () => ChatContext.calendar(DateTime(2026, 12, 24)),
      );

      final gesture = await holdMic(tester);
      connector.connections.single.serverSends(const VoiceReady());
      await recognize(tester, 300);
      expectInputAtEnd(tester);

      await gesture.up();
      await advance(tester);
    });
```

- [ ] **步骤 3：临时去掉滚动，确认新测试会失败**

把 `chat_composer.dart` 里 `_inputScrollController.jumpTo(…)` 那一行临时注释掉，跑整个测试文件：

```bash
(cd frontend && flutter test test/chat_composer_test.dart)
```

预期：14 个用例通过，7 个失败。失败的是新加的 4 条测试（「识别结果被改写」在两个平台各跑一遍，共 5 个用例），以及 Task 1 的滚动测试（2 个用例）。

- [ ] **步骤 4：恢复那一行，确认全部通过**

```bash
git diff --stat -- frontend/lib
(cd frontend && flutter test test/chat_composer_test.dart)
```

预期：第一条命令没有输出，说明实现文件已经原样恢复；然后是 `All tests passed!`，21 个用例。

- [ ] **步骤 5：勾掉 `tasks.md` 的 1.3、1.4，提交**

```bash
git add frontend/test/chat_composer_test.dart openspec/changes/voice-input-auto-scroll
git commit -m "语音输入：补自动滚动的测试（改写、松手、取消、内嵌聊天框）"
```

---

### Task 3：全部测试和静态检查（tasks.md 2.1、2.2）

**文件：** 不改代码。

**接口：** 无。

- [ ] **步骤 1：跑前端全部测试**

```bash
(cd frontend && flutter test)
```

预期：`All tests passed!`，849 个用例。如果先合入了 main 的新提交，总数会不同，以没有失败为准。

- [ ] **步骤 2：静态检查**

```bash
(cd frontend && dart analyze lib test)
```

预期：`85 issues found.`，都是原来就有的提示；输出里没有 `chat_composer.dart` 和 `chat_composer_test.dart`。

- [ ] **步骤 3：勾掉 `tasks.md` 的 2.1、2.2，提交**

```bash
git add openspec/changes/voice-input-auto-scroll
git commit -m "语音输入：自动滚动的全部测试和静态检查通过"
```

- [ ] **步骤 4：问用户要不要推送并开 PR**

用户同意后再推送、开 PR，等 CI 的 `ci-ok` 通过，然后告诉用户可以合并。合并后 `Release Android` 会自动打出新的安装包。

---

### Task 4：在手机上核对（tasks.md 2.3，需要用户操作）

装上合并后发布的新安装包（release 里的 `mysecretary.apk`），对照 `design.md` D1「改后」线框的编号 1：

- [ ] **步骤 1：** 在聊天页按住麦克风，连续说约 30 秒。超过 4 行后，刚说的字一直在输入框最后一行。
- [ ] **步骤 2：** 松手。输入框停在末尾；手指在输入框里往下拖，能看到前面的字，不会被拉回去。
- [ ] **步骤 3：** 在日历页底部的聊天框里重复步骤 1 和 2。
- [ ] **步骤 4：** 都符合就勾掉 `tasks.md` 的 2.3，这个变更可以归档。
