## 1. 基线

- [x] 1.1 在 `frontend/` 下跑 `flutter analyze` 和 `flutter test`，记下提示数和通过的测试数，作为之后每批改动的对照（此时 `refresh-ui-style` 的改动已在工作区，预期约 26 条提示、93 个测试）；验证：两条命令都能跑完，且记录下数字。
- [x] 1.2 在动代码之前，用临时的截图测试（放在 `frontend/test/zz_scratch_*.dart`，用完删除）把设置、日历、充值、登录、注册、关于页在浅色下渲染成图存到 `/tmp/shots/light-before/`，作为"浅色不变"的对照；验证：目录里有 6 张图。

## 2. 深色主题

- [x] 2.1 在 `frontend/lib/theme/app_theme.dart` 给 `AppColors` 补 `dark` 实例（色值按 design.md 的表），并把 `AppColors.lerp` 改成逐字段 `Color.lerp`；`AppColors.light` 的值一个不动；验证：`flutter analyze` 无新增提示，`flutter test` 与基线一致。
- [x] 2.2 把 `AppTheme.light` 的装配代码抽成按 `AppColors` 和 `Brightness` 构建的私有方法，`light` 和新增的 `dark` 各调用一次；两者只在 `ColorScheme.light/dark`、文字主题基础、状态栏图标（`dark` 用浅色图标、状态栏保持透明）、`extensions` 里的 `AppColors` 实例上不同；验证：`flutter analyze` 和 `flutter test` 与基线一致；再用截图测试重新渲染 1.2 的 6 个页面存到 `/tmp/shots/light-after/`，与 `light-before` 逐张对比无差异。
- [x] 2.3 `frontend/lib/main.dart` 的 `MaterialApp` 增加 `darkTheme: AppTheme.dark` 和 `themeMode: ThemeMode.system`；验证：`flutter analyze` 和 `flutter test` 与基线一致；`frontend/pubspec.yaml` 没有改动。

## 3. 协议页

- [x] 3.1 在 `frontend/lib/pages/legal/legal_page.dart` 里增加一个不依赖界面的 HTML 拼装函数：深色时在 `</head>` 前（没有就放最前面）插入一段覆盖样式，把 `html, body` 的背景和文字、`h2` 下划线、`td/th` 边框、链接颜色改成当前 `AppColors` 的颜色并加 `!important`；浅色时原样返回；验证：4.2 的单元测试覆盖这几种情形并通过。
- [x] 3.2 协议页缓存第一次取到的 HTML；深色时 WebView 背景用页面背景色，浅色保持白色；`didChangeDependencies` 发现亮度变化时用缓存按当前外观重新拼装并加载，不重新请求网络；验证：`flutter analyze` 和 `flutter test` 与基线一致；在手机上深色下打开用户协议，背景为深色、文字为浅色，页面打开期间切换系统外观能跟着变且不出现加载失败（真机目测，归入 6.2）。

## 4. 测试

- [x] 4.1 新增 `frontend/test/theme_mode_test.dart`：系统为浅色、深色时 `MaterialApp` 分别使用浅色、深色主题；运行中把平台亮度从浅切到深，带输入框的页面里已输入的文字保留；按 design.md 里的配对逐项断言深色色值对比度不低于 4.5；`AppColors.lerp` 在 0、0.5、1 处的取值正确；验证：`flutter test test/theme_mode_test.dart` 通过。
- [x] 4.2 在同一文件补协议页 HTML 拼装函数的测试：深色下覆盖样式插在 `</head>` 前、没有 `</head>` 时放最前面、浅色原样返回；验证：该文件全部通过；再把 `textWeak` 的深色值临时改成 `#707378`，确认对比度测试变红，然后还原。

## 5. 深色逐页复核

- [x] 5.1 用临时截图测试在深色下渲染设置、日历、充值、登录、注册、关于页（存到 `/tmp/shots/dark/`），逐页检查：没有整块白底、文字清晰、卡片边框可见、充值页余额卡和提示条在背景上可辨、主色元素对比足够；发现问题只调 `AppColors.dark` 的值或对应页面的取色写法；验证：6 张图都看过，每页写下结论；临时测试文件和 `/tmp/shots` 用完删除。
- [x] 5.2 无法在测试里渲染的页面（聊天、任务详情、引导、协议确认、各类弹窗和时间选择器）用代码检查：在 `frontend/lib` 里搜 `Color(0x`、`Colors.`、`fontSize:`、`BoxShadow`、`LinearGradient`，除 `theme/app_theme.dart`、头像配色、支付宝蓝、遮罩、`transparent`、协议页浅色分支的白色以外不应有命中；验证：搜索结果逐条解释清楚。

## 6. 收尾

- [x] 6.1 确认没有越界：`git status` 只出现 `frontend/lib/`、`frontend/test/theme_mode_test.dart` 和 `openspec/changes/add-dark-mode/` 下的文件（`refresh-ui-style` 的改动除外），`frontend/pubspec.yaml`、`frontend/android`、`frontend/ios` 没有改动，`zz_scratch_*` 文件已全部删除；`git diff` 里中文文案、`Icons.*` 和 `Key(...)` 与改动前一致；验证：以上检查结果都符合。
- [x] 6.2 最后一次完整验证：`flutter analyze` 和 `flutter test` 与基线一致（测试数多出新增的那几个）；然后构建 release 包装到用户手机，手机系统切到深色模式，过一遍聊天、日历、我的、充值、登录、关于、协议页，并在 App 运行中切换一次系统外观观察过渡；验证：命令输出与基线一致，用户反馈观感，需要调的颜色只改 `AppColors.dark` 一处。
