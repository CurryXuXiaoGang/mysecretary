## 1. App

- [x] 1.1 先改测试：`usage_account_test.dart` 里续期被拒后队列和权限结果清空、重新登录后照常记且权限结果再记一次。验证：跑该文件，新断言失败
- [x] 1.2 `sessionExpired()` 调 `forgetAll()`。验证：该文件和 `flutter test` 全绿

## 2. 网页版

- [x] 2.1 先写测试：`analytics/wiring.test.tsx` 里续期被拒后 `usageAccount` 和队列清空、重新登录后照常记。验证：新用例失败
- [x] 2.2 `signedOut` 里调 `forgetAll()`，改掉 `signOut` 上方过时的注释。验证：`npm test` 和构建全绿

## 3. 文档和交付

- [x] 3.1 改 `add-usage-analytics/design.md` D5。验证：`openspec validate` 两个变更都通过
- [x] 3.2 开 PR，checks 全绿（#153，d94a5254 已合并部署）

## 4. 验收（主人做，上线后）

- [x] 4.1 手机 A、B 登录同一个测试用账号，B 断网操作几下后在 A 上注销，B 联网打开：回到登录页；之后别的账号登录功能正常
  - 依据：主人 2026-12-29 在 Android 和 iPhone 装新版本后确认能正常打开；清除本机数据靠自动测试保证，上面的两台手机注销场景没有在真机上做。
