## 1. 手机

- [x] 1.1 先改 `delete_account_dialog_test.dart`：中英文逐字断言定稿文字；加小屏（320x568）2 倍字号下不溢出、能滚到底的测试。验证：改实现前这些测试失败
- [x] 1.2 改两份 ARB、重新生成 l10n、弹窗加 `scrollable: true`。验证：对照 design.md 线框核对 [1]；`flutter test test/delete_account_dialog_test.dart` 通过

## 2. 网页

- [x] 2.1 改 `web/src/i18n.ts` 中英文 `deleteWarning`，测试里逐字断言。验证：对照 design.md 线框核对 [1]；网页测试先失败后通过

## 3. 整体

- [x] 3.1 跑自动检查对应的各组。验证：全部通过
- [ ] 3.2 开 PR，检查全绿、diff 无密钥后合并，确认 CI、后端发版和 APK 发布成功。验证：流水线结果
