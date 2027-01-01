## 1. 手机和网页

- [x] 1.1 先改 `frontend/test/delete_account_dialog_test.dart` 和 `web/src/settings.test.tsx`：逐字断言带新句子的全文。验证：改文案前测试失败
- [x] 1.2 改两份 ARB 并重新生成 l10n，改 `web/src/i18n.ts` 中英文 `deleteWarning`。验证：1.1 的测试通过

## 2. 整体

- [x] 2.1 跑手机和网页两组自动检查。验证：全部通过
- [x] 2.2 开 PR，检查全绿、diff 无密钥后停下，合并由主人决定。验证：PR 号和头提交
