# 按住说话上滑发送、下滑改字 实现计划

**Goal:** 手机上按住说话时，上滑松开直接发送、下滑松开改字、原地松开照旧；取消改成输入框里的「✕」。
**Architecture:** 按钮只报告手指在哪个区，控制器记着区、结束时带出来，输入条决定发送、弹键盘还是只填入。
**Spec:** `openspec/changes/add-voice-slide-gestures/`（specs/、design.md）。和本计划冲突时以 spec 为准。

## Global Constraints

- 只改手机 `frontend/`（和 Task 2 里点名的文档）；MUST NOT 改 `web/`、`backend/`、`events.json`，不新增使用统计事件、字段、取值。
- 不加依赖。颜色、字号、圆角只用 `context.colors`、`AppText`、`AppRadius`。
- 新文案中英文一起加到两份 ARB（改完 `flutter gen-l10n`，生成的文件一起提交），不再用的键删掉。
- TDD：每条行为先写测试、跑出失败，再写实现。报告里贴红和绿两次输出。
- 检查：`cd frontend && flutter test --no-pub`、`dart analyze lib test`（不要用 `flutter analyze`：路径含中文会崩；改过的文件不得新增提示）。
- 提交信息用中文，结尾 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。不 push。

---

### Task 1: 手势、松手结果、按住时的界面

**Files:** `lib/services/voice/voice_input_controller.dart`、`lib/services/voice/audio_capture.dart`、`lib/pages/chat/widgets/voice_mic_button.dart`、`voice_status_line.dart`、`chat_composer.dart`（只做接线）、两份 ARB；测试 `test/voice_mic_button_test.dart`、`voice_input_controller_test.dart`、`voice_status_line_test.dart`。

**Produces（Task 2 按这些名字用）:**

```dart
enum VoiceRelease { fill, send, edit }              // voice_input_controller.dart
// VoiceInputState: cancelArmed 换成 VoiceRelease release（默认 fill），finishing 期间保留
void setRelease(VoiceRelease release);              // 只在 recording 时生效
class VoiceCommitted extends VoiceOutcome {
  const VoiceCommitted(this.text, {this.hitLimit = false, this.release = VoiceRelease.fill, this.complete = true});
}
// VoiceMicButton: recording, release, busy, disabled, onStart, onEnd, onCancel, onReleaseChanged
```

**控制器规则:**
- `release` 取松手那一刻 `state.release`。没松手就结束的（60 秒上限、服务端提前 done）一律 `fill`；`hitLimit`（含服务端 `reason == 'max_duration'`）一律 `fill`。
- `complete` 只有收到服务端 `done` 才是 true；超时兜底、连接断开兜底是 false。
- 原来「取消态松手 = cancel」删掉；「还没开始采集就松手 = cancel」保留。

**按钮规则（阈值做成常量）:**
- `up = 按下 y - 现在 y`，`down = -up`。进 send：`up >= 60` 且 `|dy| > |dx|`；进 edit：`down >= 32` 且 `|dy| > |dx|`。已在 send 时 `up >= 44` 就保持；已在 edit 时 `down >= 20` 就保持。
- 抬起时不重新算，用当前区。
- 进入 send 或 edit 时 `HapticFeedback.mediumImpact()`，每进一次震一次。
- 图标：空闲 `mic_none`、录音 fill `mic`、send `send`、edit `keyboard`；录音时底色 `primary`，不再用危险色。
- 按下即认领手势：`RawGestureDetector` 配 `EagerGestureRecognizer` 套在现有 `Listener` 外（挡抽屉拖出和 iOS 右滑返回），指针事件照旧用 `Listener`。
- 读屏：`Semantics(button: true, label: l.voiceMicLabel「语音输入 / Voice input」, onTap: ...)`，没在录时激活调 `onStart`，录着时激活调 `onEnd`，`hint: l.voiceMicStopHint「再点两下结束 / Double tap to finish」`（只在录着时）。`disabled`、整理中（busy 且非 recording）时激活无效。

**状态行**（design.md D4 线框编号 1–8）:

| 状态 | 内容 | 样式 |
|---|---|---|
| recording + fill | 三行：`voiceHintSend`「↑ 上滑直接发送 / ↑ Swipe up to send」、`voiceStatusRecording`「松开放进输入框 · {seconds}s / Release to insert · {seconds}s」、`voiceHintEdit`「↓ 下滑改字 / ↓ Swipe down to edit」 | `caption`、`textSecondary`，居中 |
| recording + send | 整宽块 `voiceStatusSend`「↑ 松开发送 / ↑ Release to send」 | `primary` 底、`onPrimary`、`bodyStrong`、`AppRadius.md` |
| recording + edit | 整宽块 `voiceStatusEdit`「↓ 松开编辑 / ↓ Release to edit」 | `primarySoft` 底、`primary`、`bodyStrong` |
| finishing + send | `voiceStatusSending`「正在整理，完成后发送… / Processing, will send…」 | 同原来 |
| finishing 其它 | `voiceStatusProcessing` 不变 | 同原来 |

三行和整宽块用同一个最小高度（约三行 caption，字号放大时可以长高），切换时输入条不跳。删掉 `voiceStatusCancel`。

**录音配置:** `RecordConfig(..., iosConfig: IosRecordConfig(allowHapticsAndSystemSoundsDuringRecording: true))`，其余保持默认；把这份 config 提成可测的顶层常量并加一条断言它的测试。

**测试至少覆盖:** 按钮——60/59、32/31 两侧、滞回 44/43 和 20/19、斜着划按主方向、只水平移动、整理中和置灰不响应、第二根手指、震动次数（mock `SystemChannels.platform` 看 `HapticFeedback.vibrate`）、读屏两次激活；带 `Scaffold(drawer:)` 时从 x=13 按下向右上滑，抽屉不打开。控制器——done 带出 send/edit 和 complete=true；超时兜底、断线兜底 complete=false；60 秒上限时停在 send 也得 fill；松手时没连上最后连上仍带 send。状态行——上表每一格，中英文。

现有测试里依赖「上滑取消」的（`chat_composer_test.dart` 两条）改成用系统取消触摸（`gesture.cancel()`）测同样的恢复行为，不要删掉覆盖。输入条这一步只接线：`release`、`onReleaseChanged`。

- [ ] 写失败的测试 → 实现 → 全部测试和 `dart analyze` 通过 → 提交

---

### Task 2: 松手后发送/改字/清除、首次提示、文案和文档

**Files:** `lib/pages/chat/widgets/chat_composer.dart`、`voice_message.dart`、`lib/services/voice/voice_draft.dart`、新建 `lib/services/voice/voice_gesture_hint.dart`（照 `lib/services/copy_hint.dart` 的写法）、两份 ARB、`openspec/design.md`、`README.md`、`docs/architecture.md`；测试 `test/chat_composer_test.dart`、`voice_draft_test.dart`、`inline_chat_test.dart`，需要时 `test/support/`。

**Consumes:** Task 1 的 `VoiceCommitted(text, hitLimit, release, complete)`。

**输入条处理 `VoiceCommitted`**（先照旧把 `base + text` 写进框）:
- `release == send`：按顺序判断——没 complete → 提示 `voiceSendIncomplete`「结果可能不完整，确认后再发送 / The result may be incomplete. Check it, then send.」；秘书在回复（`chatProvider.isStreaming`）→ `voiceSendBusy`「秘书还在回复，稍后再点发送 / Still replying. Tap send in a moment.」；点数已用完 → 不发；否则走现有 `_sendText()`（500 字、页面上下文、inputType、onSend 都现成）。MUST NOT 在秘书回复时调 `sendMessage`：它会直接返回而框已清空，话就丢了。
- `hitLimit`：`release` 已是 fill，只提示现有的 `voiceErrorLimit`。
- `release == edit`：下一帧（`readOnly` 已解除后）让输入框获得焦点、弹出键盘，光标在末尾。框原来就有焦点时也要弹得出来（测 `tester.testTextInput.isVisible`）。超时兜底的结果也弹；空结果、失败不弹。
- `release == fill`：不弹键盘（现状）。
- 整理中切后台 = 现有的 cancel，不发送（加测试）。
- 使用统计：`_recordVoice` 不改，仍是 `filled`。

**清除按钮（线框 9）:** `VoiceDraft` 在 `commit` 时记住提交后的全文；`bool canClear(String current)`；`String clear()` 返回按下前的文字并把「来自语音」标记恢复成 `start` 时的值；文字一改过（`onTextChanged` 收到不同的文字）、`takeInputType()`、下一次 `start()` 之后不能再清。输入框 `suffixIcon` 放 `IconButton`（`Icons.close`、key `voice-clear`、tooltip `voiceClear`「清除这次语音 / Clear this voice input」、点击区域不小于 40×40，`suffixIconConstraints` 设成 40×40，输入框不能变高），只在不录音且 `canClear` 时出现。草稿跨页面共用（`keepsDraft`），切走再回来按钮还在。

**首次提示:** 本机 `SharedPreferences` 键 `voice_gesture_hint_done`。`release == fill` 且没 hitLimit、没提示过 → 先记下再用 `showVoiceMessage` 提示 `voiceGestureHint`「下次按住时上滑直接发送，下滑改字 / Next time: swipe up while holding to send, down to edit」，停 5 秒（给 `showVoiceMessage` 加可选 `duration`）。`release` 是 send 或 edit → 直接记为提示过。读写失败不影响语音（照 `copy_hint.dart`）。现有测试里 `setUp` 需要 `SharedPreferences.setMockInitialValues`，已经断言别的语音提示条的测试不能被它干扰。

**「关于」页:** `aboutFeatureVoiceHint` 改成「按住说话，上滑发送 / Hold to talk, swipe up to send」；`about_page_test` 在 2 倍字号/窄屏下不溢出。

**横屏:** 加一条测试：844×390 下 `InlineChat` 面板展开时按住麦克风（三行提示出现）不溢出；内容区按日历页实际剩下的高度（约 254）给。溢出就修（比如让面板在空间不够时让出高度），修法写进报告。

**内嵌聊天框:** `inline_chat_test.dart` 加：上滑发送带上页面上下文、面板展开。

**文档:** `openspec/design.md` 第 3 节「按住说话」一条改成：原地松开进输入框、上滑松开直接发送、下滑松开改字，取消用框里的「✕」，完整规则见 `voice/input`；`README.md` 语音一条、`docs/architecture.md`「语音输入」一段里手机松手后的描述同样更新。验证 `grep -rn 上滑取消 openspec/design.md docs README.md` 没有结果。

- [ ] 写失败的测试 → 实现 → 全部测试和 `dart analyze` 通过 → 提交
