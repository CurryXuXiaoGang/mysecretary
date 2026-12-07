## 1. 基线

- [x] 1.1 在 `frontend/` 下跑 `flutter analyze` 和 `flutter test`，把通过的测试数和已有的分析提示数记下来，作为之后每批改动的对照；验证：两条命令都能跑完，且记录下数字。

## 2. token 和主题

- [x] 2.1 新增 `frontend/lib/theme/app_theme.dart`：`AppColors`（`ThemeExtension`，只有 `light` 实例，色值按 design.md 的表）、`AppText`（6 档字号）、`AppRadius`（8、12、20、全圆）、`context.colors` 取色扩展；验证：`flutter analyze` 无新增提示。
- [x] 2.2 在同一文件里写 `AppTheme.light`：显式构造 `ColorScheme`（`surfaceTint` 透明）；配顶栏（背景同页面、标题 Heading 档、无滚动着色）、底部导航（白底、顶部细线、选中项主色、去掉胶囊高亮）、卡片（白底、1px 细边框、圆角 12、无阴影）；`main.dart` 改为引用它并去掉 `PingFang SC`；验证：`flutter analyze` 和 `flutter test` 与基线一致，`pubspec.yaml` 没有改动。
- [x] 2.3 补齐其余组件主题：`ElevatedButton`、`FilledButton`、`TextButton`、输入框、`SwitchListTile` 用的开关、弹窗、底部弹层、分割线、`SnackBar`；验证：`flutter analyze` 和 `flutter test` 与基线一致；用户在真机上打开任意弹窗和提示条，颜色和圆角符合 design.md。

## 3. 聊天页和主壳

- [x] 3.1 改 `message_bubble.dart`：AI 气泡改白底加细边框，用户气泡保持主色实心，任务条改用次级底并复核 `colorScheme.surface` 的读取，时间戳和问候标签的颜色字号改用 token；验证：`flutter test` 与基线一致；用户在聊天页看到 AI 气泡不再有淡紫灰，任务条在气泡里看得清。
- [x] 3.2 改 `chat_page.dart`：顶栏标题和状态点、输入栏（阴影改顶部细线、输入框全圆角）、语音按钮和录音态、余额不足横幅的颜色字号圆角全部改用 token；验证：`flutter test` 与基线一致；用户在聊天页逐项过一遍，并确认状态栏图标清晰可见。
- [x] 3.3 复核 `main_scaffold.dart` 的底部导航在新主题下的样子，必要时只调样式，不换图标；验证：三个标签切换时选中项为主色、其余为弱灰，没有胶囊高亮。

## 4. "我的"页

- [x] 4.1 改 `settings_page.dart` 的头部：去掉渐变和蓝底白字，改为页面底色加深色文字，头像和昵称区保持布局；验证：`flutter test` 与基线一致；用户看到顶部没有彩色块，状态栏图标为深色。
- [x] 4.2 改 `settings_page.dart` 的额度卡、分组卡片和各行（开关行、时间行、导航行）：卡片改细边框无阴影，所有彩色图标改为次文字色，开关、时间值、箭头用 token；验证：`flutter test` 与基线一致；用户看到各行图标同色、卡片无阴影。
- [x] 4.3 改 `habit_dialog.dart`、`delete_account_dialog.dart`，以及 `avatar_widget.dart` 里的头像选择弹层（选中光晕改主色描边，头像自身的配色不动）；验证：`flutter test`（含这两个弹窗的测试）与基线一致。

## 5. 日历页和任务详情

- [x] 5.1 改 `calendar_page.dart` 的头部和月历：去掉渐变头部，`table_calendar` 内联的各项样式（标题、翻页按钮、星期标题、周末、今天、选中日、标记点）逐项改用 token，周末的粉色改弱文字色；验证：`flutter test` 与基线一致；用户看到月历只有主色一种强调色。
- [x] 5.2 改 `calendar_page.dart` 的当日列表和任务卡片：进度条渐变改纯色（完成用成功色，未完成用主色），任务强调色轮换收敛为主色加状态色，空状态、阴影、字号圆角改用 token；`calendar_page.dart:113` 的悬浮卡先判断是否真是浮层，是则保留一层很淡的阴影；验证：`flutter test` 与基线一致。
- [x] 5.3 改 `task_detail_page.dart`：颜色字号圆角改用 token；验证：`flutter test` 与基线一致；用户打开任务详情看到风格与其他页一致。

## 6. 充值页

- [x] 6.1 改 `billing_page.dart` 的余额卡：渐变改近黑实心卡加白字，点数用 Display 档；去掉文件顶部的 `_kPrimary` 常量，改用 `AppColors`；验证：`flutter test`（含 `billing_page_test.dart`）与基线一致。
- [x] 6.2 改 `billing_page.dart` 的套餐列表、支付方式、记录列表、状态标签：选中态用主色浅底加主色边框，卡片改细边框无阴影，状态标签用状态色；支付宝蓝 `#1677FF` 保持不变；验证：`flutter test`（含 `billing_page_test.dart`、`billing_records_test.dart`、`alipay_payment_flow_test.dart`）与基线一致。
- [x] 6.3 改 `refund_rules.dart` 及充值页里剩余的字号圆角写法；验证：`flutter test` 与基线一致。

## 7. 登录、注册、引导

- [x] 7.1 改 `auth_widgets.dart`：头部的 `#1A73E8` 深蓝渐变改为主色体系的纯色或页面底色，输入框、按钮、链接的颜色字号圆角改用 token；验证：`flutter test`（含 `auth_pages_test.dart`）与基线一致。
- [x] 7.2 改 `login_page.dart`、`register_page.dart`、`forgot_password_page.dart`、`onboarding_page.dart` 里剩余的颜色字号圆角；验证：`flutter test` 与基线一致；用户在登录、注册、找回密码、引导页逐页看一遍。

## 8. 其余页面

- [x] 8.1 改 `about_page.dart`：头部渐变改页面底色，功能卡图标底改次级底加主色图标，卡片改细边框无阴影；验证：`flutter test` 与基线一致。
- [x] 8.2 改 `legal_page.dart`、`legal_reconfirm_page.dart`，以及仍留在 `lib/` 里其他文件的样式字面量；验证：`flutter test` 与基线一致。

## 9. 收尾检查

- [x] 9.1 扫描遗漏：在 `frontend/lib` 里搜 `Color(0x`、`Colors.`、`fontSize:`、`BorderRadius.circular(`、`BoxShadow`、`LinearGradient`，除 `app_theme.dart`、`avatar_widget.dart` 的头像配色、支付宝蓝、以及确认保留的浮层阴影以外，不应再有命中；验证：搜索结果逐条解释清楚，剩下的都在例外清单里。
- [x] 9.2 确认没有越界：`git status` 只出现 `frontend/lib/` 和 `openspec/changes/refresh-ui-style/` 下的文件，`frontend/pubspec.yaml` 和 `frontend/test/` 没有改动；`git diff` 里新增或删除的含中文文案的行，逐条确认只是样式写法重排、文案本身没变；验证：以上三项检查结果都符合。
- [x] 9.3 最后一次完整验证：`flutter analyze` 和 `flutter test` 与基线一致；然后交给用户 `flutter run` 到本地真机，过一遍聊天、日历、我的、充值、登录、关于六个页面；验证：命令输出与基线一致，用户反馈观感，需要调的色值字号都只改 `app_theme.dart` 一处。
