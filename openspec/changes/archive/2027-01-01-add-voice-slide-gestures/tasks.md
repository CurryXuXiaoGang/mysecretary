## 1. 手势和结果

- [x] 1.1 `voice_mic_button.dart`：三种状态和阈值（D3），替换上滑取消；加按下认领手势（D7）和读屏名称、点击动作（D10）。验证：`chat_composer_test.dart` 覆盖 上滑、下滑、滑回、只水平移动、第二根手指、读屏两次点击；带抽屉的页面里从 x=13 向右上滑，抽屉不出来。
- [x] 1.2 `voice_input_controller.dart`：松手带方向，结果带"是否完整"；上限到点一律按原地。验证：`voice_input_controller_test.dart` 覆盖 done、超时兜底、断线兜底、60 秒、没连上、空结果。
- [x] 1.3 `chat_composer.dart`：按方向发送、弹键盘或只填入；秘书在回复、结果不完整时留框里并提示（D5）。验证：`chat_composer_test.dart` 覆盖 spec「上滑松开直接发送」各场景和下滑弹键盘；内嵌聊天框上滑带页面上下文。
- [x] 1.4 清除按钮（`voice_draft.dart`、`chat_composer.dart`）。验证：`chat_draft_test.dart` 覆盖 恢复原有文字、改字后消失。

## 2. 界面和文案

- [x] 2.1 `voice_status_line.dart` 按 design.md D4 的线框做，两份 ARB 中英文一起加、删掉 `voiceStatusCancel`。验证：对照线框编号 1–9；`voice_status_line_test.dart`、`l10n_parity_test.dart` 通过；深浅色、2 倍字号、横屏无溢出。
- [ ] 2.2 震动和 `audio_capture.dart` 的 iOS 录音选项（D6）。验证：测试里断言进入状态时各震一次；两台真机录音中能感到震动。
- [x] 2.3 首次提示和「关于」页文字（D8）。验证：测试覆盖只提示一次、用过手势后不提示。
- [x] 2.4 使用统计不变。验证：`usage_wiring_test.dart` 通过，`events.json` 没有改动。

## 3. 文档和隐私政策

- [x] 3.1 更新 `openspec/design.md` 第 3 节「按住说话」和 `docs/` 里提到上滑取消的地方。验证：`grep -rn 上滑取消 openspec/design.md docs README.md` 没有结果。
- [x] 3.2 在 `curryxu` 仓库改隐私政策第（九）项中英文那一句（D9），单独开 PR，先于装新 App 上线。验证：线上隐私政策页能看到新句子；是否需要重新确认按那边现有的版本规则核对后告诉主人。 2027-01-01 归档时核对：协议 V3.8 由 curryxu 的发布流水线发布成功（含线上检查），时间早于 #176 合并；版本日期不变，不要求重新确认。
- [x] 3.3 归档并同步后手工改 `openspec/specs/voice/input/spec.md` 的 Purpose（现在写着"松开后留在输入框里供用户修改，点发送才发出"）。验证：Purpose 提到上滑发送、下滑改字。 2027-01-01 归档时已改。

## 4. 真机验收

- [ ] 4.1 Android 和 iPhone 各试：上滑发送、下滑改字（键盘弹出）、原地松开、清除、提问页和详情页底部下滑够不够、聊天页上滑时抽屉不出来、录音中来电、读屏说一句、横屏。验证：逐项记录结果。

  2026-12-31 模拟器走查（假后端、假识别，录音用真插件）：Android 14 和 iPhone 17e 上原地松开、上滑发送、下滑改字并弹键盘、✕ 清除通过；iPhone 上从按钮左缘斜着上滑不出抽屉；Android 上录音中切后台取消、横屏日历页按住不溢出通过。震动、来电、读屏、真实识别、提问页和详情页底部下滑要在真机上验，这一项保持未勾。
