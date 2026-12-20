# 第 2 片：Flutter 界面文案 实现计划

> **给执行计划的 agent：** 必须使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans 逐任务执行。步骤用复选框（`- [ ]`）跟踪。

**目标：** `frontend/lib` 里所有给用户看的中文字符串迁移到 ARB，英文界面下任何页面都没有汉字；中文界面的显示与迁移前逐字一致。

**架构：** 页面用 `context.l10n.xxx`；没有 `BuildContext` 的代码用 `currentL10n()`；顶层 `const` 文案改成接收 `AppLocalizations` 的函数；日期用 `DateFormat` 按语言格式化；靠第 1 片的两道闸门（`no_hardcoded_cjk_test`、`l10n_parity_test`）保证没有遗漏。

**技术栈：** Flutter、`gen-l10n`、`intl ^0.20.3`。

**规格：** `design.md` D5–D7、D15；`specs/user/language`（"面向用户文案的总原则"）。

## 全局约束（摘要）

- **中文文案逐字不变**：`app_zh.arb` 里的值就是原来的字符串，原有断言中文的测试不改断言。例外在对应任务里明说。
- 样式只用 `context.colors`、`AppText`、`AppRadius`；本片不改任何布局和颜色。
- 不碰支付逻辑：账单页只换文字。
- `debugPrint` 日志保持中文，不进 ARB。
- 提交信息用中文并带 `Co-Authored-By: Claude <noreply@anthropic.com>`。

## 本片的迁移套路（任务 2.1–2.5 共用）

**为什么这一片没有把约 330 条文案的完整表格写进计划：**这是机械的"提取—翻译—替换"，每一步由闸门测试验证完整性（漏一条中文、少一个英文键、英文里残留汉字都会让测试失败）。计划里给出：套路、命名和翻译规则、全部带参数或有结构的文案、`const` 和逻辑依赖文案这些容易出错的点，以及每个任务的完整测试。下面第 2.4 任务里的"我的"页是一份完整的逐条示例。

**套路（对每个文件重复）：**

- [ ] **A. 先写英文渲染测试，看它失败**：把该页现有测试里的 pump 辅助函数加一个 `Locale locale = testZh` 参数，新增一个用例用 `testEn` 渲染并调用 `expectNoCjk(tester)`（见任务 2.1 里的 `english_render.dart`）。没有现成测试的页面，参照最相近的测试新建一个。
- [ ] **B. 提取文案**：把文件里每个含汉字的字符串字面量（`no_hardcoded_cjk_test` 失败信息会列出文件，`grep -nP "['\"][^'\"]*[\x{4e00}-\x{9fff}][^'\"]*['\"]" 文件` 能看到行号）逐条加进 `app_zh.arb`（值=原字符串）和 `app_en.arb`（英文）。
- [ ] **C. 重新生成并替换源码**：`cd frontend && flutter gen-l10n`；页面里用 `context.l10n.键`，非页面代码用 `currentL10n().键`；因此引入的 `const` 要去掉。
- [ ] **D. 从白名单删掉该文件**：编辑 `frontend/test/no_hardcoded_cjk_test.dart` 里的 `pendingFiles`。
- [ ] **E. 运行**：`flutter test test/<该页的测试> test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart && flutter analyze`，再跑一遍全部 `flutter test`。
- [ ] **F. 提交**，一个任务一次提交。

**键名规则：**`<区域><内容>`，小驼峰，如 `settingsSectionTime`、`loginSubmit`。多处共用的词放 `common*`：`commonCancel`（取消 / Cancel）、`commonConfirm`（确认 / Confirm）、`commonRetry`（重试 / Retry）、`commonClose`（关闭 / Close）、`commonSubmit`（提交 / Submit）、`commonClear`（清除 / Clear）。同一个中文在不同页面含义相同就复用键，不要重复建。

**参数和复数：**含变量的字符串在 ARB 里用 `{name}`，并在中文模板里声明类型；英文里数量相关的用 ICU 复数。例：

```json
"settingsEstimatedReplies": "≈ {count} 条 AI 回复",
"@settingsEstimatedReplies": { "placeholders": { "count": { "type": "int" } } }
```

```json
"settingsEstimatedReplies": "≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}"
```

`l10n_parity_test` 只比较参数名，所以中文写 `{count}`、英文写 plural 是允许的。英文 plural 里要写 `{count}`，**不能用 `#`**：gen-l10n 不支持 `#`，会把它原样显示成 `#`（`l10n_plural_test` 有闸门）。

**英文文案风格：**简短、口语、不翻译腔；产品名只写 `mysecretary`；"点数"一律译 `points`；按钮用动词开头（`Log in`、`Top up`）；错误提示不加感叹号；"请稍后重试"译 `Please try again later.`。

---

## 任务 2.1：登录、注册、找回密码、错误提示

**文件：**
- 新建：`frontend/test/support/english_render.dart`
- 修改：`frontend/lib/pages/login/login_page.dart`、`register_page.dart`、`forgot_password_page.dart`、`auth_widgets.dart`、`frontend/lib/services/api_error.dart`、`frontend/lib/providers/auth_provider.dart`
- 修改：`frontend/lib/l10n/app_zh.arb`、`app_en.arb`
- 测试：`frontend/test/auth_pages_test.dart`（加英文用例）、`frontend/test/api_error_test.dart`（新建）

**接口：**
- 产出：`renderedStrings(WidgetTester)`、`expectNoCjk(WidgetTester, {Set<String> allow})`（后面每个页面任务都用）；`errorMessageOf(Object error, {String? fallback})`（`fallback` 为空时用 `currentL10n().errorGeneric`）；`passwordError(AppLocalizations l, String value)`；`legalLinkSpans(BuildContext)` 内部的连接词改用 `legalAnd`。

- [ ] **步骤 1：新建英文渲染辅助** `frontend/test/support/english_render.dart`

```dart
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

final _cjk = RegExp(r'[\u4e00-\u9fff]');

// 当前屏幕上所有给用户看的字符串：文字、输入框标签和提示、tooltip、语义标签
List<String> renderedStrings(WidgetTester tester) {
  final out = <String>[];
  for (final w in tester.allWidgets) {
    if (w is Text) {
      out.add(w.data ?? w.textSpan?.toPlainText() ?? '');
    } else if (w is RichText) {
      out.add(w.text.toPlainText());
    } else if (w is TextField) {
      final d = w.decoration;
      out.addAll([d?.labelText, d?.hintText, d?.helperText, d?.errorText].whereType<String>());
    } else if (w is Tooltip) {
      out.add(w.message ?? '');
    } else if (w is Semantics) {
      out.addAll([w.properties.label, w.properties.hint, w.properties.value].whereType<String>());
    }
  }
  return out;
}

// allow：用户自己写的内容（昵称、任务标题）可以是中文，不算界面文案
void expectNoCjk(WidgetTester tester, {Set<String> allow = const {}}) {
  final offenders = renderedStrings(tester)
      .where((s) => _cjk.hasMatch(s) && !allow.any(s.contains))
      .toSet()
      .toList();
  expect(offenders, isEmpty, reason: '英文界面里出现了汉字：\n${offenders.join('\n')}');
}
```

- [ ] **步骤 2：写失败测试**

`frontend/test/api_error_test.dart`：

```dart
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/services/api_error.dart';

DioException _error(Object? data, {int? status, DioExceptionType type = DioExceptionType.badResponse}) {
  final options = RequestOptions(path: '/x');
  return DioException(
    requestOptions: options,
    type: type,
    response: data == null ? null : Response(requestOptions: options, statusCode: status, data: data),
  );
}

void main() {
  tearDown(() => AppLanguage.current = 'zh');

  test('服务端给了 message 就原样用（服务端已经按语言返回）', () {
    expect(errorMessageOf(_error({'message': 'Email already registered'})), 'Email already registered');
  });

  test('没有 message 时用兜底文案，跟随当前语言', () {
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown)), '操作失败，请稍后重试');
    AppLanguage.current = 'en';
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown)), 'Something went wrong. Please try again later.');
  });

  test('网络类错误和限流、校验错误按语言给提示', () {
    AppLanguage.current = 'en';
    expect(errorMessageOf(_error(null, type: DioExceptionType.connectionTimeout)), 'Network connection failed. Check your connection and try again.');
    expect(errorMessageOf(_error({'message': 'ThrottlerException: Too Many Requests'})), 'Too many attempts. Please try again later.');
    expect(errorMessageOf(_error({'message': ['email must be an email']})), 'Please check that everything is filled in correctly.');
  });

  test('调用方传了 fallback 就用调用方的', () {
    expect(errorMessageOf(_error(null, type: DioExceptionType.unknown), fallback: '登录失败，请重试'), '登录失败，请重试');
  });
}
```

在 `frontend/test/auth_pages_test.dart` 里：给文件里现有的 pump 辅助函数（`pumpApp` 或同类，搜索 `testMaterialAppRouter(`）加参数 `Locale locale = testZh` 并透传给 `testMaterialAppRouter(locale: locale)`；同时 `import 'support/english_render.dart';`。然后新增（页面路径按文件里已有的路由名）：

```dart
  for (final path in ['/login', '/register', '/forgot-password']) {
    testWidgets('英文界面下 $path 没有汉字', (tester) async {
      AppLanguage.current = 'en';
      addTearDown(() => AppLanguage.current = 'zh');
      await pumpApp(tester, initialLocation: path, locale: testEn);
      expectNoCjk(tester);
    });
  }
```

（`pumpApp` 的真实名字和参数照 `auth_pages_test.dart` 现有的写；如果它不接受初始路径，沿用该文件里打开三个页面的现有方式，各写一个用例。）

- [ ] **步骤 3：运行，确认失败**

```bash
cd frontend && flutter test test/api_error_test.dart test/auth_pages_test.dart
```

预期：`api_error_test` 失败（英文兜底还是中文），三个英文渲染用例失败（页面里有汉字）。

- [ ] **步骤 4：加 ARB**（中文值逐字取自源码；下表是本任务全部键）

| 键 | 中文 | English |
|---|---|---|
| `errorGeneric` | 操作失败，请稍后重试 | Something went wrong. Please try again later. |
| `errorNetwork` | 网络连接失败，请检查网络后重试 | Network connection failed. Check your connection and try again. |
| `errorThrottled` | 操作太频繁，请稍后再试 | Too many attempts. Please try again later. |
| `errorValidation` | 请检查输入内容是否完整、格式是否正确 | Please check that everything is filled in correctly. |
| `commonCancel` / `commonRetry` / `commonConfirm` / `commonClose` / `commonSubmit` / `commonClear` | 取消 / 重试 / 确认 / 关闭 / 提交 / 清除 | Cancel / Retry / Confirm / Close / Submit / Clear |
| `authEmail` | 邮箱 | Email |
| `authEmailCode` | 邮箱验证码 | Email code |
| `authPassword` | 密码 | Password |
| `authNewPassword` | 新密码 | New password |
| `authSetPassword` | 设置密码 | Set a password |
| `authPasswordHint` | 8–64 位，需同时包含字母和数字 | 8–64 characters, with letters and numbers |
| `authPasswordTooShort` | 密码至少需要 8 位 | Password must be at least 8 characters |
| `authPasswordTooLong` | 密码最多 64 位 | Password can be at most 64 characters |
| `authPasswordNeedsBoth` | 密码需要同时包含字母和数字 | Password needs both letters and numbers |
| `authCodeSent` | 验证码已发送，请查收邮件（可能在垃圾邮件里） | Code sent. Check your email (it may be in spam). |
| `authCodeSendFailed` | 验证码发送失败，请稍后重试 | Couldn't send the code. Please try again later. |
| `authGetCode` | 获取验证码 | Get code |
| `authResendIn`（参数 `seconds`:int） | {seconds}s 后重发 | Resend in {seconds}s |
| `authEnterValidEmail` | 请输入正确的邮箱地址 | Enter a valid email address |
| `authEnterEmailFirst` | 请先输入正确的邮箱地址 | Enter a valid email address first |
| `authEnterCode` | 请输入邮箱收到的 6 位验证码 | Enter the 6-digit code from your email |
| `loginTagline` | 用自然语言管理你的任务与日程 | Manage your tasks and schedule in plain language |
| `loginSubmit` | 登录 | Log in |
| `loginPasswordRequired` | 请输入密码 | Enter your password |
| `loginFailed` | 登录失败，请重试 | Login failed. Please try again. |
| `loginGoRegister` | 注册新账号 | Create an account |
| `loginForgotPassword` | 忘记密码？ | Forgot password? |
| `loginAgreementPrefix` | 登录即表示你已阅读并同意 | By logging in, you agree to our |
| `legalTermsLink` | 《用户协议》 | Terms of Service |
| `legalPrivacyLink` | 《隐私政策》 | Privacy Policy |
| `legalAnd` | 和 | " and "（英文值两侧各一个空格） |
| `registerTitle` | 注册账号 | Create account |
| `registerAgreeFirst` | 请先勾选同意《用户协议》和《隐私政策》 | Please agree to the Terms of Service and Privacy Policy first |
| `registerAgreementPrefix` | 我已阅读并同意 | I have read and agree to the |
| `registerFailed` | 注册失败，请重试 | Sign-up failed. Please try again. |
| `registerSubmit` | 注册并登录 | Sign up and log in |
| `forgotTitle` | 重置密码 | Reset password |
| `forgotEmailLabel` | 注册时使用的邮箱 | Email you signed up with |
| `forgotEmailFirst` | 请先输入注册时使用的邮箱 | Enter the email you signed up with first |
| `forgotDone` | 密码已重置，请用新密码登录 | Password reset. Log in with your new password. |
| `forgotFailed` | 重置失败，请重试 | Reset failed. Please try again. |
| `forgotSubmit` | 重置密码 | Reset password |

`loginAgreementPrefix` 的英文末尾不带空格，由 `legalLinkSpans` 里 `TextSpan(text: ' ')` 或 `legalAnd` 两侧空格处理：英文渲染为 `By logging in, you agree to our Terms of Service and Privacy Policy`，实现时在英文值末尾补一个空格并在 `app_en.arb` 里写成 `"By logging in, you agree to our "`。

- [ ] **步骤 5：重写 `api_error.dart`**

```dart
import 'package:dio/dio.dart';
import '../l10n/app_language.dart';

// 把接口错误转成可以直接展示给用户的提示；服务端的 message 已经按请求语言返回
String errorMessageOf(Object error, {String? fallback}) {
  final l = currentL10n();
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map) {
      final message = data['message'];
      if (message is String && message.isNotEmpty) {
        // @nestjs/throttler 的默认英文提示
        if (message.contains('ThrottlerException')) return l.errorThrottled;
        return message;
      }
      // class-validator 的校验错误是英文数组，对用户没有意义
      if (message is List && message.isNotEmpty) return l.errorValidation;
    }
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.connectionError:
        return l.errorNetwork;
      default:
        break;
    }
  }
  return fallback ?? l.errorGeneric;
}
```

`retryAfterSecondsOf` 原样保留。

- [ ] **步骤 6：替换其余源码**

- `auth_provider.dart:85`：`errorMessageOf(e, fallback: currentL10n().loginFailed)`，加 `import '../l10n/app_language.dart';`。
- `auth_widgets.dart`：`passwordError(AppLocalizations l, String value)` 返回 `l.authPasswordTooShort` 等；`PasswordField` 的 `label` 默认值改成 `String? label`，`build` 里 `label ?? context.l10n.authPassword`；发送验证码按钮文案用 `context.l10n.authResendIn(_remaining)` / `authGetCode`；`legalLinkSpans` 返回 `[link(l.legalTermsLink,'/legal/terms'), TextSpan(text: l.legalAnd), link(l.legalPrivacyLink,'/legal/privacy')]`。
- `login_page.dart`、`register_page.dart`、`forgot_password_page.dart`：按上表逐条替换；`_login`、`_registerBlockedReason` 这类在 `State` 里返回提示的方法直接用 `context.l10n`。
- 所有调用 `passwordError(x)` 的地方改成 `passwordError(context.l10n, x)`（`grep -rn "passwordError(" lib test`），测试里的调用用 `lookupAppLocalizations(testZh)`。

- [ ] **步骤 7：套路 D–F**：从 `pendingFiles` 删掉 `login_page.dart`、`register_page.dart`、`forgot_password_page.dart`、`auth_widgets.dart`、`api_error.dart`、`auth_provider.dart`（若它已无汉字字面量），运行：

```bash
cd frontend && flutter gen-l10n && flutter test test/api_error_test.dart test/auth_pages_test.dart test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart && flutter analyze && flutter test
git add frontend && git commit -m "$(cat <<'EOF'
登录、注册、找回密码和错误提示改用本地化文案

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.2：聊天页、消息气泡、日期格式

**文件：**
- 新建：`frontend/lib/l10n/date_text.dart`、`frontend/test/date_text_test.dart`、`frontend/lib/pages/chat/greetings.dart`、`frontend/test/chat_greetings_test.dart`
- 修改：`frontend/lib/pages/chat/chat_page.dart`、`frontend/lib/pages/chat/widgets/message_bubble.dart`
- 修改：`app_zh.arb`、`app_en.arb`

**接口：**
- 产出：`monthDayText(DateTime, String locale)`、`yearMonthText`、`yearMonthDayText`（任务 2.3 也用）；`morningGreeting(AppLocalizations, List<Task>)`、`morningEmptyGreeting`、`eveningGreeting`、`progressGreeting`、`formatMessageTime(DateTime dt, DateTime now, AppLocalizations l, String locale)`。

**为什么拆出纯函数：**`ChatPage` 依赖 TTS 和语音插件，不好在 widget 测试里起；问候语和时间格式是纯逻辑，拆出来可以直接测中英两种输出。

- [ ] **步骤 1：写失败测试**

`frontend/test/date_text_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/date_text.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final d = DateTime(2026, 12, 19, 15, 30);

  test('中文', () {
    expect(monthDayText(d, 'zh'), '12月19日');
    expect(yearMonthText(d, 'zh'), '2026年12月');
    expect(yearMonthDayText(d, 'zh'), '2026年12月19日');
  });

  test('英文没有月、日字样', () {
    expect(monthDayText(d, 'en'), 'Dec 19');
    expect(yearMonthText(d, 'en'), 'December 2026');
    expect(yearMonthDayText(d, 'en'), 'Dec 19, 2026');
  });
}
```

`frontend/test/chat_greetings_test.dart`：

```dart
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/pages/chat/greetings.dart';
import 'support/task_fixtures.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('晨间问候：没有任务', () {
    expect(morningEmptyGreeting(zh), '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。');
    expect(morningEmptyGreeting(en), isNot(contains(RegExp(r'[\u4e00-\u9fff]'))));
  });

  test('晨间问候：最多列 3 条，超过时写总数，带开始时间', () {
    final tasks = [
      makeTask(id: '1', title: '写周报', startTime: '09:00'),
      makeTask(id: '2', title: '健身', startTime: null),
      makeTask(id: '3', title: '读书', startTime: null),
      makeTask(id: '4', title: '开会', startTime: null),
    ];
    final text = morningGreeting(zh, tasks);
    expect(text, contains('• 写周报（09:00）'));
    expect(text, contains('• 健身'));
    expect(text, isNot(contains('开会')));
    expect(text, contains('…共4项'));

    final textEn = morningGreeting(en, tasks);
    expect(textEn, contains('• 写周报 (09:00)'));
    expect(textEn, contains('…4 in total'));
    expect(textEn.replaceAll(RegExp('写周报|健身|读书|开会'), ''), isNot(contains(RegExp(r'[\u4e00-\u9fff]'))));
  });

  test('晚间总结和日间进展问候有英文', () {
    for (final text in [eveningGreeting(en), progressGreeting(en)]) {
      expect(text, isNot(contains(RegExp(r'[\u4e00-\u9fff]'))));
    }
    expect(progressGreeting(zh), '现在进行到哪里了？有需要调整今天安排的吗？');
  });
}
```

`makeTask` 是 `frontend/test/support/task_fixtures.dart` 里现成的构造函数（默认标题 `开会`、开始时间 `15:00`），所以不带时间的任务要显式传 `startTime: null`。

在文件 `frontend/test/chat_time_test.dart` 里测消息时间：

```dart
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('zh');
    await initializeDateFormatting('en');
  });

  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));
  final now = DateTime(2026, 12, 19, 18, 0);

  test('今天只显示时间', () {
    expect(formatMessageTime(DateTime(2026, 12, 19, 9, 5), now, zh, 'zh'), '09:05');
    expect(formatMessageTime(DateTime(2026, 12, 19, 9, 5), now, en, 'en'), '09:05');
  });

  test('昨天', () {
    expect(formatMessageTime(DateTime(2026, 12, 18, 9, 5), now, zh, 'zh'), '昨天 09:05');
    expect(formatMessageTime(DateTime(2026, 12, 18, 9, 5), now, en, 'en'), 'Yesterday 09:05');
  });

  test('今年更早', () {
    expect(formatMessageTime(DateTime(2026, 3, 5, 9, 5), now, zh, 'zh'), '3月5日 09:05');
    expect(formatMessageTime(DateTime(2026, 3, 5, 9, 5), now, en, 'en'), 'Mar 5 09:05');
  });

  test('往年', () {
    expect(formatMessageTime(DateTime(2025, 3, 5, 9, 5), now, zh, 'zh'), '2025年3月5日 09:05');
    expect(formatMessageTime(DateTime(2025, 3, 5, 9, 5), now, en, 'en'), 'Mar 5, 2025 09:05');
  });
}
```

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/date_text_test.dart test/chat_greetings_test.dart test/chat_time_test.dart
```

预期：编译失败，三个新文件里的函数都不存在。

- [ ] **步骤 3：实现** `frontend/lib/l10n/date_text.dart`

```dart
import 'package:intl/intl.dart';

String monthDayText(DateTime d, String locale) => DateFormat.MMMd(locale).format(d);
String yearMonthText(DateTime d, String locale) => DateFormat.yMMMM(locale).format(d);
String yearMonthDayText(DateTime d, String locale) => DateFormat.yMMMd(locale).format(d);
```

`frontend/lib/pages/chat/greetings.dart`

```dart
import '../../l10n/app_localizations.dart';
import '../../models/task.dart';

String eveningGreeting(AppLocalizations l) => l.chatGreetingEvening;

String morningEmptyGreeting(AppLocalizations l) => l.chatGreetingMorningEmpty;

String progressGreeting(AppLocalizations l) => l.chatGreetingProgress;

String morningGreeting(AppLocalizations l, List<Task> tasks) {
  final titles = tasks
      .take(3)
      .map((t) => '• ${t.title}${t.startTime != null ? l.chatGreetingStartTime(t.startTime!) : ''}')
      .join('\n');
  final more = tasks.length > 3 ? '\n${l.chatGreetingTotal(tasks.length)}' : '';
  return l.chatGreetingMorning(titles, more);
}
```

`message_bubble.dart` 里把 `_formatTime` 改成顶层函数并让 `State` 调用它：

```dart
import 'package:intl/intl.dart';
import '../../../l10n/app_localizations.dart';
import '../../../l10n/date_text.dart';
```

```dart
String formatMessageTime(DateTime dt, DateTime now, AppLocalizations l, String locale) {
  final local = dt.toLocal();
  final today = DateTime(now.year, now.month, now.day);
  final msgDay = DateTime(local.year, local.month, local.day);
  final timeStr = '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
  if (msgDay == today) return timeStr;
  if (msgDay == today.subtract(const Duration(days: 1))) return l.chatTimeYesterday(timeStr);
  if (local.year == now.year) return '${monthDayText(local, locale)} $timeStr';
  return '${yearMonthDayText(local, locale)} $timeStr';
}
```

原来调用 `_formatTime(x)` 的地方改成 `formatMessageTime(x, DateTime.now(), context.l10n, Localizations.localeOf(context).languageCode)`，删除旧的 `_formatTime`（`DateFormat` 的 import 若只有这里没用就别加）。

- [ ] **步骤 4：加 ARB**

| 键 | 中文 | English |
|---|---|---|
| `chatGreetingEvening` | 好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。 | How did today go? I can sum it up for you, and we can check what to prepare for tomorrow. |
| `chatGreetingMorningEmpty` | 早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。 | Good morning! Nothing planned for today yet. Tell me what you'd like to do and I'll plan it. |
| `chatGreetingProgress` | 现在进行到哪里了？有需要调整今天安排的吗？ | How's it going? Anything to adjust in today's plan? |
| `chatGreetingMorning`（参数 `titles`、`more`: String） | 早上好！今天有以下安排：\n{titles}{more}\n\n有什么需要调整的吗？ | Good morning! Here's your plan for today:\n{titles}{more}\n\nAnything to adjust? |
| `chatGreetingStartTime`（`time`: String） | （{time}） | " ({time})" |
| `chatGreetingTotal`（`count`: int） | …共{count}项 | …{count} in total |
| `chatTimeYesterday`（`time`: String） | 昨天 {time} | Yesterday {time} |
| `chatTitleStreaming` | 正在思考… | Thinking… |
| `chatTitleIdle` | 随时为您服务 | Here whenever you need me |
| `chatTtsOn` | 开启语音播报 | Turn on voice replies |
| `chatTtsOff` | 关闭语音播报 | Turn off voice replies |
| `chatInputHint` | 有什么想安排的… | What would you like to plan… |
| `chatInputHintNoCredits` | 点数不足，请先充值 | Not enough points. Top up first. |
| `chatNoCreditsBanner` | 点数不足，点击充值继续使用 | Out of points. Tap to top up and keep going. |
| `chatTooLong` | 内容太长，请精简或分成几条说 | That's too long. Shorten it or split it into a few messages. |
| `chatReleaseToSend`（`seconds`: int） | 松开发送 {seconds}s | Release to send {seconds}s |
| `chatAndroidMicTooltip` | 请使用键盘上的麦克风进行语音输入 | Use the microphone on your keyboard for voice input |
| `chatAndroidMicHint` | 请点击键盘右下角麦克风 🎤 进行语音输入 | Tap the 🎤 microphone at the bottom right of your keyboard for voice input |
| `chatVoiceUnavailable`（`detail`: String） | 语音识别不可用：{detail} | Voice input isn't available: {detail} |

注意 `chatGreetingStartTime` 英文值以一个空格开头（`" ({time})"`），中文是全角括号且无空格，保证 `• 写周报（09:00）` 与原来逐字一致。`chatTitleStreaming`/`chatTitleIdle`/`chatTtsOn`/`chatTtsOff` 的原文在 `chat_page.dart:301`、`:314`，对照原文逐字取值。

- [ ] **步骤 5：替换 `chat_page.dart`**

问候部分（原 `chat_page.dart:148-175`）改为：

```dart
      final l = context.l10n;
      ...
      ref.read(chatProvider.notifier).addProactiveGreeting(eveningGreeting(l));
      ...
      if (tasks.isEmpty) {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningEmptyGreeting(l));
      } else {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningGreeting(l, tasks));
      }
      ...
      ref.read(chatProvider.notifier).addProactiveGreeting(progressGreeting(l));
```

这段在 `async` 方法里，取 `l` 要在第一个 `await` 之前，或在 `await` 之后确认 `mounted` 再取，照该方法里已有的 `mounted` 检查写。其余字符串（标题、输入框提示、SnackBar、语音错误前缀）按上表替换；语音错误这一处只把前缀换成 `l.chatVoiceUnavailable('${e.message ?? e.code}')`，错误码映射留到任务 4.5。

- [ ] **步骤 6：套路 D–F**：从 `pendingFiles` 删 `chat_page.dart`、`message_bubble.dart`；`flutter gen-l10n` 并运行全部测试；

```bash
cd frontend && flutter gen-l10n && flutter test test/date_text_test.dart test/chat_greetings_test.dart test/chat_time_test.dart test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart && flutter analyze && flutter test
git add frontend && git commit -m "$(cat <<'EOF'
聊天页和消息时间改用本地化文案，日期按语言格式化

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.3：日历与任务详情

**文件：**
- 修改：`frontend/lib/models/task.dart`、`frontend/lib/pages/calendar/calendar_page.dart`、`task_detail_page.dart`
- 新建：`frontend/test/task_labels_test.dart`
- 修改：`frontend/test/support/l10n_host.dart`（加 `zhL10n`、`enL10n`）
- 测试：`frontend/test/calendar_card_completion_test.dart`、`task_detail_load_test.dart`（加英文用例）

**接口：**
- 产出：`enum TaskStatusKind { completed, cancelled, notStarted, inProgress, unconfirmed }`、`Task.statusKind`、`TaskLabels` 扩展的 `levelLabel(AppLocalizations)` 和 `statusLabel(AppLocalizations)`。

**必须先处理的一个坑：**`calendar_page.dart:366-370` 用 `task.displayStatus == '未确认'`、`== '未开始'` 这样的**中文文本做逻辑判断**（决定勾选圈的颜色）。一旦 `displayStatus` 本地化，这段逻辑在英文下会悄悄失效。所以先把状态判断抽成枚举，界面文案只做显示。

- [ ] **步骤 1：写失败测试** `frontend/test/task_labels_test.dart`

```dart
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_localizations.dart';
import 'package:mysecretary/models/task.dart';
import 'support/task_fixtures.dart';

void main() {
  final zh = lookupAppLocalizations(const Locale('zh'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('层级名', () {
    final expected = {1: ('年', 'Year'), 2: ('月', 'Month'), 3: ('周', 'Week'), 4: ('日', 'Day')};
    for (final e in expected.entries) {
      final task = makeTask(id: 't${e.key}', title: 'x', level: e.key);
      expect(task.levelLabel(zh), e.value.$1);
      expect(task.levelLabel(en), e.value.$2);
    }
  });

  test('已完成和已取消', () {
    expect(makeTask(id: '1', title: 'x', status: 2).statusKind, TaskStatusKind.completed);
    expect(makeTask(id: '1', title: 'x', status: 2).statusLabel(zh), '已完成');
    expect(makeTask(id: '1', title: 'x', status: 2).statusLabel(en), 'Done');
    expect(makeTask(id: '1', title: 'x', status: 3).statusKind, TaskStatusKind.cancelled);
    expect(makeTask(id: '1', title: 'x', status: 3).statusLabel(en), 'Cancelled');
  });

  test('进行中、未开始、未确认的文案', () {
    final labels = {
      TaskStatusKind.inProgress: ('进行中', 'In progress'),
      TaskStatusKind.notStarted: ('未开始', 'Not started'),
      TaskStatusKind.unconfirmed: ('未确认', 'Unconfirmed'),
    };
    for (final e in labels.entries) {
      expect(statusKindLabel(e.key, zh), e.value.$1);
      expect(statusKindLabel(e.key, en), e.value.$2);
    }
  });
}
```

（`makeTask` 已经支持 `level` 和 `status` 参数。）

- [ ] **步骤 2：运行，确认失败**

```bash
cd frontend && flutter test test/task_labels_test.dart
```

预期：编译失败，`levelLabel`、`statusKind` 不存在。

- [ ] **步骤 3：改 `task.dart`**

删掉 `levelName` 和 `displayStatus`，新增（`displayStatus` 里的时间比较逻辑原样搬进 `statusKind`，只把返回的字符串换成枚举值）：

```dart
import '../l10n/app_localizations.dart';

enum TaskStatusKind { completed, cancelled, notStarted, inProgress, unconfirmed }

String statusKindLabel(TaskStatusKind kind, AppLocalizations l) {
  switch (kind) {
    case TaskStatusKind.completed: return l.taskStatusDone;
    case TaskStatusKind.cancelled: return l.taskStatusCancelled;
    case TaskStatusKind.notStarted: return l.taskStatusNotStarted;
    case TaskStatusKind.inProgress: return l.taskStatusInProgress;
    case TaskStatusKind.unconfirmed: return l.taskStatusUnconfirmed;
  }
}

extension TaskLabels on Task {
  String levelLabel(AppLocalizations l) {
    switch (level) {
      case 1: return l.taskLevelYear;
      case 2: return l.taskLevelMonth;
      case 3: return l.taskLevelWeek;
      case 4: return l.taskLevelDay;
      default: return l.taskLevelUnknown;
    }
  }

  String statusLabel(AppLocalizations l) => statusKindLabel(statusKind, l);
}
```

在 `Task` 类里：

```dart
  TaskStatusKind get statusKind {
    if (status == 2) return TaskStatusKind.completed;
    if (status == 3) return TaskStatusKind.cancelled;
    // ……原 displayStatus 里 now/taskStart/taskEnd 的计算原样保留，仅把返回值替换：
    //   '进行中' → TaskStatusKind.inProgress，'未确认' → TaskStatusKind.unconfirmed，'未开始' → TaskStatusKind.notStarted
  }
```

（把原 `displayStatus` 的方法体整体搬过来，不改任何比较条件。）

- [ ] **步骤 4：改页面**

- `calendar_page.dart:366-370`：

```dart
    final kind = task.statusKind;
    final ring = kind == TaskStatusKind.unconfirmed
        ? c.warning
        : kind == TaskStatusKind.notStarted
            ? c.textWeak
            : c.primary;
```

  `task.displayStatus` 作为显示文字的地方改 `task.statusLabel(context.l10n)`。
- `task_detail_page.dart:142`、`:244`：`'${task.levelName}级任务'` → `context.l10n.taskLevelTask(task.levelLabel(context.l10n))`；`:161`：`task.statusLabel(context.l10n)`；`'${e.value.levelName}: ${e.value.title}'` → `'${e.value.levelLabel(l)}: ${e.value.title}'`。
- 日期标题（`calendar_page.dart:39`、`:62`、`:83`）：`monthDayText(selected, locale)`、`yearMonthText(now, locale)`、`monthDayText(now, locale)`，`locale = Localizations.localeOf(context).languageCode`。
- 语义标签（`calendar_page.dart:376`）改成 `l.calendarCheckDone(task.title)` / `l.calendarCheckUndo(task.title)`。

- [ ] **步骤 5：加 ARB**

| 键 | 中文 | English |
|---|---|---|
| `taskLevelYear` / `taskLevelMonth` / `taskLevelWeek` / `taskLevelDay` / `taskLevelUnknown` | 年 / 月 / 周 / 日 / 未知 | Year / Month / Week / Day / Unknown |
| `taskLevelTask`（`level`: String） | {level}级任务 | {level}-level task |
| `taskStatusDone` / `taskStatusCancelled` / `taskStatusNotStarted` / `taskStatusInProgress` / `taskStatusUnconfirmed` | 已完成 / 已取消 / 未开始 / 进行中 / 未确认 | Done / Cancelled / Not started / In progress / Unconfirmed |
| `calendarToday` | 今天 | Today |
| `calendarProgress`（`done`、`total`: int） | {done} / {total} 项已完成 | {done} / {total} done |
| `calendarTaskCount`（`count`: int） | {count} 项安排 | {count, plural, one{{count} item} other{{count} items}} |
| `calendarAllDone` | 全部完成 | All done |
| `calendarAbout`（`minutes`: int） | 约{minutes}分钟 | ~{minutes} min |
| `calendarCheckDone`（`title`: String） | 「{title}」已完成，点击取消 | "{title}" is done. Tap to undo. |
| `calendarCheckUndo`（`title`: String） | 标记「{title}」为已完成 | Mark "{title}" as done |
| `taskDetailTimeRange` | 时间段 | Time |
| `taskDetailPeriodRange`（`start`、`end`: String） | {start} 至 {end} | {start} to {end} |
| `taskDetailEstimate` | 预计耗时 | Estimated time |
| `taskDetailEstimateValue`（`minutes`: int） | 约 {minutes} 分钟 | About {minutes} minutes |
| `taskDetailStatus` | 状态 | Status |
| `taskDetailLoadFailed` | 加载失败，请稍后重试 | Couldn't load. Please try again later. |

页面里其余中文（页眉、空状态、按钮等）照套路 B 提取，英文遵循风格规则。

- [ ] **步骤 6：宿主里加语言对象，英文渲染测试**

`frontend/test/support/l10n_host.dart` 末尾加：

```dart
import 'package:mysecretary/l10n/app_localizations.dart' show lookupAppLocalizations;

final zhL10n = lookupAppLocalizations(testZh);
final enL10n = lookupAppLocalizations(testEn);
```

（import 放到文件顶部。）给 `calendar_card_completion_test.dart` 和 `task_detail_load_test.dart` 的 pump 辅助函数加 `Locale locale = testZh` 参数，各加一个 `testEn` + `expectNoCjk(tester, allow: {任务标题里的中文})` 的用例；断言勾选圈的语义标签在英文下为 `Mark "…" as done`。

- [ ] **步骤 7：套路 D–F**：`pendingFiles` 删 `task.dart`、`calendar_page.dart`、`task_detail_page.dart`；

```bash
cd frontend && flutter gen-l10n && flutter test test/task_labels_test.dart test/calendar_card_completion_test.dart test/task_detail_load_test.dart test/no_hardcoded_cjk_test.dart && flutter analyze && flutter test
git add frontend && git commit -m "$(cat <<'EOF'
日历和任务详情改用本地化文案，任务状态改成枚举，不再靠中文文字做判断

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.4：我的页及子页面

**文件：**
- 修改：`frontend/lib/pages/settings/settings_page.dart`、`habit_dialog.dart`、`delete_account_dialog.dart`
- 修改：`frontend/lib/widgets/avatar_widget.dart`
- 修改：`frontend/lib/pages/about/about_page.dart`、`feedback/feedback_page.dart`、`legal/legal_page.dart`、`legal/legal_reconfirm_page.dart`、`onboarding/onboarding_page.dart`
- 修改：`frontend/lib/config/app_config.dart`
- 测试：`frontend/test/settings_reminder_test.dart`、`habit_dialog_test.dart`、`delete_account_dialog_test.dart`、`feedback_page_test.dart`、`onboarding_reminder_test.dart`（各加英文用例），新建 `frontend/test/about_page_test.dart`、`avatar_names_test.dart`

**接口：**
- 产出：`deleteAccountWarning(AppLocalizations)`、`feedbackPublicNotice(AppLocalizations)`（原来的顶层 `const` 改成函数）；`AvatarDef.name(AppLocalizations)`。

### 逐条示例：`settings_page.dart`

下表是这个文件全部 45 个字符串字面量，中文值照抄源码。**这就是套路 B 的完整样子**，其余页面照此处理。

| 键 | 中文 | English |
|---|---|---|
| `settingsDefaultNickname` | 用户 | User |
| `settingsAccountBadge` | 私人秘书账户 | Personal assistant account |
| `settingsSectionAssistant` | 助手设置 | Assistant |
| `settingsAssistantAvatar` | 秘书头像 | Assistant avatar |
| `settingsAssistantAvatarHint` | 点击更换助手形象 | Tap to change the assistant's look |
| `settingsVoiceReply` | 语音播报 | Voice replies |
| `settingsVoiceReplyHint` | 助手回复时自动朗读 | Read replies aloud automatically |
| `settingsHabit` | 助手记住的习惯 | Habits the assistant remembers |
| `settingsHabitHint` | 查看或清除助手记下的偏好 | View or clear saved preferences |
| `settingsSectionTime` | 时间偏好 | Time preferences |
| `settingsMorningGreeting` / `settingsNightSummary` / `settingsSleepStart` / `settingsSleepEnd` / `settingsWorkStart` / `settingsWorkEnd` | 晨间问候 / 晚间总结 / 睡眠开始 / 睡眠结束 / 工作开始 / 工作结束 | Morning greeting / Evening summary / Sleep starts / Sleep ends / Work starts / Work ends |
| `settingsSectionSystem` | 系统 | System |
| `settingsCalendarPermission` | 系统日历权限 | Calendar permission |
| `settingsCalendarPermissionHint` | 允许写入任务到系统日历 | Allow adding tasks to your calendar |
| `settingsReminder` | 任务提醒 | Task reminders |
| `settingsReminderPermissionOff` | 通知权限已关闭 | Notification permission is off |
| `settingsReminderHint` | 任务开始时发一条通知 | Notify me when a task starts |
| `settingsOpenSystemSettings` | 去系统设置 | Open system settings |
| `settingsExactOff` | 精确提醒未开启，通知可能晚几分钟 | Exact reminders are off, so notifications may be a few minutes late |
| `settingsExactEnable` | 去开启精确提醒 | Turn on exact reminders |
| `settingsReminderDenied` | 未授予通知权限，任务提醒未开启 | Notification permission wasn't granted, so task reminders are off |
| `settingsReminderDialogBody` | 需要通知权限才能在任务开始时提醒你，请到系统设置里开启 | Notification permission is needed to remind you when tasks start. Turn it on in system settings. |
| `settingsGoToSettings` | 去设置 | Open settings |
| `settingsSectionAbout` | 关于 | About |
| `settingsFeedback` | 意见反馈 | Feedback |
| `settingsFeedbackHint` | 遇到问题或有建议，告诉我们 | Report a problem or share an idea |
| `settingsAboutUs` | 关于我们 | About us |
| `legalTermsTitle` / `legalPrivacyTitle` | 用户协议 / 隐私政策 | Terms of Service / Privacy Policy |
| `settingsSectionAccount` | 账户 | Account |
| `settingsLogout` | 退出登录 | Log out |
| `settingsLogoutConfirm` | 确认退出吗？退出后需重新登录 | Log out? You'll need to log in again. |
| `settingsLogoutAction` | 退出 | Log out |
| `settingsDeleteAccount` | 注销账户 | Delete account |
| `settingsDeleteFailed` | 注销失败，请稍后重试 | Couldn't delete the account. Please try again later. |
| `settingsBalance`（`balance`: int） | {balance} 点 | {balance, plural, one{{balance} point} other{{balance} points}} |
| `settingsEstimatedReplies`（`count`: int） | ≈ {count} 条 AI 回复 | ≈ {count, plural, one{{count} AI reply} other{{count} AI replies}} |
| `settingsTopUp` | 充值 | Top up |

（`我的` 标题用第 1 片已有的 `tabMine`；取消用 `commonCancel`；"系统"分组里的语言行已经在任务 1.7 本地化。）

- [ ] **步骤 1：先写英文渲染测试**，在 `settings_reminder_test.dart` 里给 `pumpSettings` 加 `Locale locale = testZh` 并透传，然后加：

```dart
  testWidgets('英文界面下"我的"页没有汉字', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await pumpSettings(tester, locale: testEn);
    expectNoCjk(tester, allow: {testUser.nickname!});
    expect(find.text('Account'), findsOneWidget);
    expect(find.text('Log out'), findsWidgets);
  });
```

加 `import 'support/english_render.dart';`、`import 'package:mysecretary/l10n/app_language.dart';`。运行确认失败：`cd frontend && flutter test test/settings_reminder_test.dart`。

- [ ] **步骤 2：把上表加进两份 ARB，替换 `settings_page.dart`**，规则：

  - `Text('私人秘书账户', ...)` → `Text(context.l10n.settingsAccountBadge, ...)`；
  - `_buildSection(context, '助手设置', [...])` 的标题参数传 `context.l10n.settingsSectionAssistant`；
  - `Text('$balance 点', ...)` → `Text(context.l10n.settingsBalance(balance), ...)`；`'≈ $replies 条 AI 回复'` → `context.l10n.settingsEstimatedReplies(replies)`；
  - `State` 里的 `_logout`、`_toggleReminder`、`_askOpenNotificationSettings`、`_deleteAccount` 在 `await` 之后要用 `context` 前都已有 `mounted` 检查，沿用，直接 `context.l10n`；对话框 `builder: (ctx) =>` 里用 `ctx.l10n`。

- [ ] **步骤 3：其余文件的特殊点**

  - **`deleteAccountWarning`**（`delete_account_dialog.dart:5`）和 **`feedbackPublicNotice`**（`feedback_page.dart:6`）是被测试引用的顶层 `const`。改成函数 `String deleteAccountWarning(AppLocalizations l) => l.settingsDeleteWarning;`，用 `grep -rn "deleteAccountWarning\|feedbackPublicNotice" lib test` 找到全部引用并改成传 `lookupAppLocalizations(testZh)`（测试）或 `context.l10n`（页面）。中文值逐字不变。
  - **头像名称**（`avatar_widget.dart:19-64`，43 条）：`_AvatarDef('🧑‍💻', '程序员', [...])` 是 `const` 列表。把第二个字段从 `String name` 改成 `String Function(AppLocalizations) name`，列表去掉 `const`、改成 `final`，例如 `_AvatarDef('👩‍💻', (l) => l.avatarProgrammer, [...])`，用到名称的地方（头像选择网格的标签）改 `def.name(context.l10n)`。名称一共约 34 个不同的值，键名 `avatarProgrammer`、`avatarDoctor`、`avatarPolice`、`avatarChef`、`avatarArtist`、`avatarTeacher`、`avatarAstronaut`、`avatarSinger`、`avatarBusiness`、`avatarCat`、`avatarDog`、`avatarFox`、`avatarPanda`、`avatarBear`、`avatarKoala`、`avatarLion`、`avatarTiger`、`avatarFrog`、`avatarPenguin`、`avatarButterfly`、`avatarDragon`、`avatarBoy`、`avatarGirl`、`avatarWizard`、`avatarSuperhero`、`avatarAiAssistant`（中文 `AI助手`，英文 `AI assistant`）、`avatarRobotArm`、`avatarIdea`、`avatarCrystalBall`、`avatarStar`、`avatarBrain`、`avatarRocket`、`avatarRainbow`；英文分别是 Programmer、Doctor、Police officer、Chef、Artist、Teacher、Astronaut、Singer、Professional、Cat、Dog、Fox、Panda、Bear、Koala、Lion、Tiger、Frog、Penguin、Butterfly、Dragon、Boy、Girl、Wizard、Superhero、AI assistant、Robot arm、Idea、Crystal ball、Star、Brain、Rocket、Rainbow。另有 `avatarPickUser`（选择我的头像 / Choose your avatar）、`avatarPickAi`（选择秘书头像 / Choose the assistant's avatar），确认用 `commonConfirm`。
  - **关于页**（`about_page.dart`）：功能列表 `_FeatureDef(icon, '自然语言', '用日常对话管理任务')` 同样改成取本地化文案（`const` 去掉）。键与英文：`aboutTagline`（您的智能日程管理助手 / Your smart schedule assistant）、`aboutTitle`（关于我们 / About us）、`aboutVersion`（应用版本 / App version）、`aboutUpdated`（更新日期 / Last updated）、`aboutUpdatedValue`（2026年12月 / December 2026）、`aboutSectionProduct`（产品介绍 / About the product）、`aboutProductBody`（原两段文字 / 英文两段：`mysecretary is a smart scheduling app built around natural conversation. Just tell the assistant your plans in everyday language and it breaks them into tasks, arranges your time, and syncs everything to your calendar.\n\nWhether it's a yearly goal, a project plan, or today's to-do list, mysecretary helps you stay on top of it.`）、`aboutSectionFeatures`（核心功能 / Key features）、`aboutSectionContact`（联系我们 / Contact us）、`aboutFeedbackLabel`（产品反馈 / Feedback）、`aboutBusinessLabel`（商务合作 / Business）、`aboutCopyright`（© 2026 我的秘书开源项目  保留所有权利 / © 2026 mysecretary open-source project. All rights reserved.）、`aboutFeatureNatural` / `aboutFeatureNaturalHint`（自然语言 / 用日常对话管理任务 → Natural language / Manage tasks by chatting）、`aboutFeatureBreakdown` / `Hint`（AI 拆解 / 自动分解复杂目标 → AI breakdown / Splits big goals into steps）、`aboutFeatureCalendar` / `Hint`（日历同步 / 任务同步系统日历 → Calendar sync / Tasks sync to your calendar）、`aboutFeatureVoice` / `Hint`（语音交互 / 语音输入与播报 → Voice / Voice input and replies）。邮箱地址和版本号 `1.0.0` 不是文案，保持原样。
  - **引导页**（`onboarding_page.dart`，30 条）：按套路提取。时区选项 `_timezoneTile('亚洲/上海（中国标准时间）', 'Asia/Shanghai')`：键 `onboardingTzShanghai`（亚洲/上海（中国标准时间） / Asia/Shanghai (China Standard Time)）、`onboardingTzHongKong`（亚洲/香港 / Asia/Hong Kong）；文件里其余时区选项照此各建一个键。
  - **协议页**（`legal_page.dart`、`legal_reconfirm_page.dart`）：标题用 `legalTermsTitle`/`legalPrivacyTitle`，`加载失败，请检查网络连接` → `legalLoadFailed`（Couldn't load. Check your connection.），`重试` → `commonRetry`；重新确认页的链接文字复用 `legalTermsLink`/`legalPrivacyLink`，连接词 `' 和 '`（两侧空格）新建 `legalAndSpaced`（中文 ` 和 `，英文 ` and `），其余键 `legalReconfirmTitle`（协议更新 / Terms updated）、`legalReconfirmBody`（我们更新了用户协议和隐私政策，请重新阅读并确认。 / We've updated our Terms of Service and Privacy Policy. Please review and confirm.）、`legalReconfirmRead`（请阅读： / Please read: ）、`legalReconfirmAgree`（我已阅读并同意 / I have read and agree to the ）、`legalReconfirmSubmit`（确认并继续 / Confirm and continue）、`legalReconfirmFailed`（操作失败，请重试 / That didn't work. Please try again.）。
  - **`app_config.dart`**：`AppConfig.appName` 的所有引用（`grep -rn "appName" lib`）改用 `context.l10n.appName`，没有引用就删掉常量。

- [ ] **步骤 3：各页英文渲染测试**

  - `habit_dialog_test.dart`、`delete_account_dialog_test.dart`、`feedback_page_test.dart`、`onboarding_reminder_test.dart`：照步骤 1 的方式给 pump 加 `locale` 并各加一个 `expectNoCjk` 用例。
  - 新建 `frontend/test/about_page_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/l10n/app_language.dart';
import 'package:mysecretary/pages/about/about_page.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/english_render.dart';
import 'support/l10n_host.dart';

void main() {
  testWidgets('关于页中文', (tester) async {
    await tester.pumpWidget(ProviderScope(child: testMaterialApp(theme: AppTheme.light, home: const AboutPage())));
    expect(find.text('关于我们'), findsOneWidget);
  });

  testWidgets('关于页英文没有汉字，名称是 mysecretary', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await tester.pumpWidget(ProviderScope(
      child: testMaterialApp(theme: AppTheme.light, home: const AboutPage(), locale: testEn),
    ));
    expectNoCjk(tester);
    expect(find.textContaining('mysecretary'), findsWidgets);
  });
}
```

  - 新建 `frontend/test/avatar_names_test.dart`：对 `avatarOptions`（或该文件里头像列表的公开名称，若是私有的先加一个 `@visibleForTesting` 的 getter）逐个用 `enL10n` 取名并断言没有汉字且不为空。

- [ ] **步骤 4：套路 D–F**：从 `pendingFiles` 删 `settings_page.dart`、`habit_dialog.dart`、`delete_account_dialog.dart`、`avatar_widget.dart`、`about_page.dart`、`feedback_page.dart`、`legal_page.dart`、`legal_reconfirm_page.dart`、`onboarding_page.dart`、`app_config.dart`、`main.dart`（只剩 `debugPrint` 的文件按闸门提示删）；

```bash
cd frontend && flutter gen-l10n && flutter test && flutter analyze
git add frontend && git commit -m "$(cat <<'EOF'
我的页、头像、关于、反馈、引导、协议页改用本地化文案

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

预期：`flutter test` 全绿；闸门测试通过。

---

## 任务 2.5：账单页（只换文字，不改支付行为）

**文件：**
- 修改：`frontend/lib/pages/billing/billing_page.dart`、`refund_rules.dart`、`frontend/lib/models/order_record.dart`、`frontend/lib/services/alipay_payment.dart`
- 测试：`frontend/test/billing_page_test.dart`、`billing_records_test.dart`、`alipay_payment_flow_test.dart`

**接口：**
- 产出：`refundRules(AppLocalizations)`（原来的 `const refundRules` 改成函数，返回 4 条规则）。

**特殊点：**

- `refund_rules.dart`：`const refundRules = [...]` 被充值页的计费说明和退款确认框共用，并且注释写明"要和用户协议第五条（五）保持一致"。改成

```dart
List<String> refundRules(AppLocalizations l) => [l.refundRule1, l.refundRule2, l.refundRule3, l.refundRule4];
```

  中文值逐字取原来的四条；英文必须和任务 3.5 起草的英文用户协议第五条（五）一致——**这一步先按含义翻译，3.5 起草协议时回来核对并统一措辞**。四条英文：`A full refund is only possible within two months of payment, and only if none of the points from this top-up have been used.` / `The refund equals the amount actually paid for the order and goes back to your original Alipay account.` / `Bonus points are not refundable and don't count toward the refund amount.` / `Bonus points are used first, then purchased points from earliest to latest top-up.`
- `order_record.dart:62`：`packageName: json['packageName'] as String? ?? '充值'` 是模型里的中文默认名。改成 `packageName: json['packageName'] as String?`（字段类型改为 `String?`），显示处用 `record.packageName ?? context.l10n.billingDefaultPackage`（充值 / Top-up）。
- `alipay_payment.dart:72` 的 `'下单失败，请稍后重试'`、`:87` 的 `fallback: '充值失败，请稍后重试'` 在没有 `BuildContext` 的服务里，用 `currentL10n()`：键 `billingOrderFailed`（下单失败，请稍后重试 / Couldn't place the order. Please try again later.）、`billingTopUpFailed`（充值失败，请稍后重试 / Top-up failed. Please try again later.）。`PaymentResult.message` 里已经是文案，不改结构。
- 带参数的（来自 `billing_page.dart`）：

| 键 | 中文 | English |
|---|---|---|
| `billingAdded`（`points`: int） | 点数已到账，已获得 {points} 点 | Points added: +{points} |
| `billingTopUpSuccess`（`points`: int） | 充值成功，已获得 {points} 点 | Top-up successful: +{points} points |
| `billingRefundDone`（`amount`: String） | 退款成功：¥{amount} 将退回你的支付宝账户 | Refund successful: ¥{amount} will go back to your Alipay account |
| `billingPayButton` | 支付宝支付 | Pay with Alipay |
| `billingPayButtonWithPackage`（`price`、`points`） | 支付宝支付  ¥{price}（{points} 点） | Pay with Alipay  ¥{price} ({points} points) |
| `billingBalance`（`balance`: int） | {balance} 点 | {balance, plural, one{{balance} point} other{{balance} points}} |
| `billingEstimatedReplies`（`count`: int） | ≈ {count} 条 AI 回复 | ≈ {count, plural, one{{count} AI reply} other{{count} AI replies}} |
| `billingRecordLine`（`amount`: String、`points`: int） | ¥{amount} · {points} 点 | ¥{amount} · {points} points |
| `billingPackagePoints`（`points`: int） | {points} 点 | {points, plural, one{{points} point} other{{points} points}} |
| `billingRefundConfirmAmount`（`amount`） | 退款 ¥{amount}，款项退回你的原支付宝账户。 | Refund ¥{amount}. The money goes back to your original Alipay account. |
| `billingRefundConfirmDeduct`（`points`: int） | 将扣回这笔订单的 {points} 点，退款后不能恢复。 | {points} points from this order will be deducted and can't be restored after the refund. |
| `billingRefundExpired` | 已超过两个月，不能退款 | More than two months have passed, so this can't be refunded |

  订单时间 `DateFormat('MM-dd HH:mm')` 与语言无关，保持。其余文案（页眉、套餐、状态、按钮、退款原因）按套路 B 提取。`¥` 和金额格式不变。

- [ ] **步骤 1：先写失败的英文测试**，给 `billing_page_test.dart` 的 pump 辅助加 `locale` 参数，加：

```dart
  testWidgets('英文界面下账单页没有汉字，支付行为不变', (tester) async {
    AppLanguage.current = 'en';
    addTearDown(() => AppLanguage.current = 'zh');
    await pumpBilling(tester, locale: testEn);
    expectNoCjk(tester);
    expect(find.textContaining('Alipay'), findsWidgets);
  });
```

（`pumpBilling` 用该文件里现有 pump 辅助的真实名字。）`billing_records_test.dart` 同样加一个用 `testEn` 渲染记录列表的用例；`alipay_payment_flow_test.dart` 加一个用例：英文下 `place order` 失败得到的 `PaymentResult.message` 是 `Couldn't place the order. Please try again later.`。运行确认失败。

- [ ] **步骤 2：提取、替换、删白名单**（套路 B–D），`billing_page.dart`、`refund_rules.dart`、`order_record.dart`、`alipay_payment.dart` 从 `pendingFiles` 删除。**不要改 `BillingApi`、订单状态机、轮询、退款判定的任何逻辑。**

- [ ] **步骤 3：运行并提交**

```bash
cd frontend && flutter gen-l10n && flutter test test/billing_page_test.dart test/billing_records_test.dart test/alipay_payment_flow_test.dart test/order_record_test.dart test/no_hardcoded_cjk_test.dart && flutter analyze && flutter test
git add frontend && git commit -m "$(cat <<'EOF'
账单页改用本地化文案，支付逻辑不变

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.6：Android 通知渠道名随语言更新

**文件：**
- 修改：`frontend/lib/services/task_reminder/local_notifications_platform.dart`、`reminder_platform.dart`、`task_reminder_scheduler.dart`
- 修改：`frontend/lib/providers/language_provider.dart`
- 测试：`frontend/test/task_reminder_scheduler_test.dart`、`frontend/test/support/reminder_fakes.dart`

**背景：**通知内容只有任务标题，唯一随语言变化的是 Android 系统设置里显示的渠道名（现在是 `static const channelName = '任务提醒'`）。Android 允许用同一个渠道 ID 再次创建渠道来更新它的名称。

**接口：**
- 产出：`ReminderPlatform.updateChannelName(String name)`；`TaskReminderScheduler.onLanguageChanged(String name)`。

- [ ] **步骤 1：写失败测试**，在 `task_reminder_scheduler_test.dart` 里：

```dart
  test('切换语言后用新的名称重新创建通知渠道', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform, permissions: FakeReminderPermissions());
    await scheduler.onLanguageChanged('Task reminders');
    expect(platform.channelNames, ['Task reminders']);
  });

  test('不影响已经安排好的通知', () async {
    final platform = FakeReminderPlatform();
    final scheduler = makeScheduler(platform, permissions: FakeReminderPermissions());
    await scheduler.onLanguageChanged('Task reminders');
    expect(platform.scheduled, isEmpty);
    expect(platform.cancelledAll, 0);
  });
```

在 `reminder_fakes.dart` 的 `FakeReminderPlatform` 里加 `final channelNames = <String>[]; @override Future<void> updateChannelName(String name) async => channelNames.add(name);`（`scheduled`、`cancelledAll` 用该 fake 里已有的字段名，没有就按现有字段对应。）

- [ ] **步骤 2：实现**

`reminder_platform.dart` 的抽象类加 `Future<void> updateChannelName(String name);`；`local_notifications_platform.dart`：

```dart
  static const channelId = '...'; // 保持原值
  static const defaultChannelName = 'Task reminders';

  Future<void> updateChannelName(String name) async {
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(
      AndroidNotificationChannel(channelId, name, importance: Importance.high),
    );
  }
```

  `init` 里创建渠道时用 `currentL10n().reminderChannelName`；`AndroidNotificationDetails(channelId, channelName, ...)` 里的名称同样取它（该参数只在渠道不存在时有效）；原来的 `static const channelName = '任务提醒'` 删除。`TaskReminderScheduler.onLanguageChanged(String name) => platform.updateChannelName(name)`。键 `reminderChannelName`：任务提醒 / Task reminders。

- [ ] **步骤 3：在 `languageProvider` 里接上**：`LanguageNotifier._update` 之后，如果 `next.code` 变了，调用一个可选回调 `onChanged`；`languageProvider` 创建时传入 `(code) => TaskReminderScheduler.shared.onLanguageChanged(lookupAppLocalizations(Locale(code)).reminderChannelName)`（用 `try/catch` 吞掉异常并 `debugPrint('通知渠道名更新失败: $e')`）。`LanguageNotifier` 新增构造参数 `void Function(String code)? onChanged` 并在 `_update` 里状态变化时调用；`language_provider_test.dart` 加一条：选择语言时 `onChanged` 被调用一次、值没变时不调用。

- [ ] **步骤 4：运行并提交**

```bash
cd frontend && flutter gen-l10n && flutter test test/task_reminder_scheduler_test.dart test/language_provider_test.dart test/no_hardcoded_cjk_test.dart && flutter analyze && flutter test
git add frontend && git commit -m "$(cat <<'EOF'
切换语言时更新 Android 通知渠道名称，任务通知内容不变

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.7：iOS 与 Android 原生显示名和权限说明

**文件：**
- 修改：`frontend/ios/Runner/Info.plist`、`frontend/ios/Runner.xcodeproj/project.pbxproj`（通过 Xcode）
- 新建：`frontend/ios/Runner/en.lproj/InfoPlist.strings`、`frontend/ios/Runner/zh-Hans.lproj/InfoPlist.strings`
- 修改：`frontend/android/app/src/main/AndroidManifest.xml`
- 新建：`frontend/android/app/src/main/res/values/strings.xml`、`values-zh/strings.xml`

**说明：**这一层由系统在 App 之外显示，不受 App 内语言影响；默认（不是中文的系统语言）显示英文。

- [ ] **步骤 1：Android**

`res/values/strings.xml`：

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">mysecretary</string>
</resources>
```

`res/values-zh/strings.xml`：

```xml
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">我的秘书</string>
</resources>
```

`AndroidManifest.xml`：`android:label="我的秘书"` → `android:label="@string/app_name"`。

- [ ] **步骤 2：iOS 的 `Info.plist`**：把 `CFBundleDisplayName` 的值改成 `mysecretary`；`NSSpeechRecognitionUsageDescription`、`NSMicrophoneUsageDescription`、`NSCalendarsUsageDescription`、`NSCalendarsFullAccessUsageDescription` 的值改成英文默认值；`CFBundleDevelopmentRegion` 保持 `$(DEVELOPMENT_LANGUAGE)`；加：

```xml
	<key>CFBundleLocalizations</key>
	<array>
		<string>en</string>
		<string>zh-Hans</string>
	</array>
```

英文默认值：

| 键 | 英文 |
|---|---|
| `NSSpeechRecognitionUsageDescription` | Speech recognition lets you add and manage tasks by speaking. |
| `NSMicrophoneUsageDescription` | The microphone is used to record your voice commands. |
| `NSCalendarsUsageDescription` | Calendar access lets us sync your tasks to your calendar. |
| `NSCalendarsFullAccessUsageDescription` | Full calendar access lets us read and write your task schedule. |

- [ ] **步骤 3：iOS 本地化文件**

`en.lproj/InfoPlist.strings`：

```
"CFBundleDisplayName" = "mysecretary";
"NSSpeechRecognitionUsageDescription" = "Speech recognition lets you add and manage tasks by speaking.";
"NSMicrophoneUsageDescription" = "The microphone is used to record your voice commands.";
"NSCalendarsUsageDescription" = "Calendar access lets us sync your tasks to your calendar.";
"NSCalendarsFullAccessUsageDescription" = "Full calendar access lets us read and write your task schedule.";
```

`zh-Hans.lproj/InfoPlist.strings`（值取自原 `Info.plist`，逐字不变）：

```
"CFBundleDisplayName" = "我的秘书";
"NSSpeechRecognitionUsageDescription" = "需要语音识别权限，以便您通过说话来添加和管理任务";
"NSMicrophoneUsageDescription" = "需要麦克风权限，以便录制您的语音指令";
"NSCalendarsUsageDescription" = "需要日历权限，以便将您的任务同步到系统日历";
"NSCalendarsFullAccessUsageDescription" = "需要日历完整访问权限，以便读取和写入您的任务日程";
```

- [ ] **步骤 4：把这两个文件登记到 Xcode 工程**：用 Xcode 打开 `frontend/ios/Runner.xcworkspace`，在 Runner 组上右键 Add Files，选中两个 `.lproj` 里的 `InfoPlist.strings`（勾选 Runner target）；然后 Project > Info > Localizations 里确认有 `English` 和 `Chinese (Simplified)`。不要手工编辑 `project.pbxproj`。

- [ ] **步骤 5：验证**

```bash
cd frontend && flutter build apk --debug
$ANDROID_HOME/build-tools/*/aapt dump badging build/app/outputs/flutter-apk/app-debug.apk | grep -E "application-label"
```

预期：`application-label:'mysecretary'`，并出现 `application-label-zh:'我的秘书'`。iOS（手工）：`flutter build ios --simulator --no-codesign` 成功；在模拟器里把系统语言设为英文，桌面名称是 `mysecretary`、首次点麦克风弹出英文权限说明；设为简体中文后是"我的秘书"和中文说明；在 App 内切换语言不会改变桌面名称。把验证结果记在 PR 描述里。

- [ ] **步骤 6：提交**

```bash
git add frontend/ios frontend/android
git commit -m "$(cat <<'EOF'
应用名称和 iOS 权限说明按手机系统语言显示，英文下叫 mysecretary

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

---

## 任务 2.8：收尾——白名单清零和英文走查

**文件：**
- 修改：`frontend/test/no_hardcoded_cjk_test.dart`

- [ ] **步骤 1：确认白名单只剩一项**

```bash
cd frontend && grep -n "'lib/" test/no_hardcoded_cjk_test.dart
```

预期：只有 `'lib/widgets/language_picker.dart'` 一行。如果还有别的，说明对应文件没迁完，回到对应任务。

- [ ] **步骤 2：全量验证**

```bash
cd frontend && flutter gen-l10n && flutter analyze && flutter test
```

预期：无新增告警，`All tests passed!`。

- [ ] **步骤 3：英文走查（手工）**：在模拟器或真机上，用英文逐页走一遍并确认没有汉字：登录、注册（含发送验证码按钮倒计时）、找回密码、聊天（含空状态、输入框、点数不足状态、语音按钮提示）、日历（月视图标题、当天标题、任务卡片、勾选）、任务详情、"我的"页（含各弹窗）、账单（含套餐、记录、退款确认）、关于、反馈、两份协议、协议重新确认页、引导页四步。后端文案（报错、验证码邮件、协议内容）要到第 3 片才变成英文，走查时遇到后端返回的中文属于预期，记下来即可。把走查结果（通过 / 发现的问题和修复提交）写进 PR 描述。

- [ ] **步骤 4：第 2 片收尾，开 PR**

```bash
cd backend && npm test && npm run lint
```

预期：通过（本片没有动后端，这一步只是确认没有互相影响）。
