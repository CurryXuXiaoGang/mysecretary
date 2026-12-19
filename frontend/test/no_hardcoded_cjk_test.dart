import 'dart:io';
import 'package:flutter_test/flutter_test.dart';

// 还没迁移到本地化资源的文件。每迁完一个文件就把它从这里删掉；
// 最终只剩语言选择面板——它的两个选项必须用各自的语言书写。
const pendingFiles = <String>{
  'lib/config/app_config.dart',
  'lib/models/order_record.dart',
  'lib/models/task.dart',
  'lib/pages/about/about_page.dart',
  'lib/pages/billing/billing_page.dart',
  'lib/pages/billing/refund_rules.dart',
  'lib/pages/calendar/calendar_page.dart',
  'lib/pages/calendar/task_detail_page.dart',
  'lib/pages/chat/chat_page.dart',
  'lib/pages/chat/widgets/message_bubble.dart',
  'lib/pages/feedback/feedback_page.dart',
  'lib/pages/legal/legal_page.dart',
  'lib/pages/legal/legal_reconfirm_page.dart',
  'lib/pages/login/auth_widgets.dart',
  'lib/pages/login/forgot_password_page.dart',
  'lib/pages/login/login_page.dart',
  'lib/pages/login/register_page.dart',
  'lib/pages/onboarding/onboarding_page.dart',
  'lib/pages/settings/delete_account_dialog.dart',
  'lib/pages/settings/habit_dialog.dart',
  'lib/pages/settings/settings_page.dart',
  'lib/providers/auth_provider.dart',
  'lib/services/alipay_payment.dart',
  'lib/services/api_error.dart',
  'lib/services/task_reminder/local_notifications_platform.dart',
  'lib/widgets/avatar_widget.dart',
  'lib/widgets/language_picker.dart',
};

final _cjk = RegExp(r'[一-鿿]');
final _literal = RegExp('\'[^\'\n]*\'|"[^"\n]*"');

String stripLineComment(String line) {
  String? quote;
  for (var i = 0; i < line.length; i++) {
    final ch = line[i];
    if (quote != null) {
      if (ch == r'\') {
        i++;
      } else if (ch == quote) {
        quote = null;
      }
    } else if (ch == "'" || ch == '"') {
      quote = ch;
    } else if (ch == '/' && i + 1 < line.length && line[i + 1] == '/') {
      return line.substring(0, i);
    }
  }
  return line;
}

// 返回源码里含汉字的字符串字面量；注释和 debugPrint 日志不算界面文字
List<String> cjkLiterals(String source) {
  final hits = <String>[];
  for (final raw in source.split('\n')) {
    if (raw.contains('debugPrint(')) continue;
    final line = stripLineComment(raw);
    for (final m in _literal.allMatches(line)) {
      final text = m.group(0)!;
      if (_cjk.hasMatch(text)) hits.add(text);
    }
  }
  return hits;
}

void main() {
  test('cjkLiterals 认字符串、不认注释和日志', () {
    expect(cjkLiterals("const a = '你好';"), ["'你好'"]);
    expect(cjkLiterals("const a = 'x'; // 中文注释"), isEmpty);
    expect(cjkLiterals("// 'only comment 中文'"), isEmpty);
    expect(cjkLiterals("debugPrint('任务通知初始化失败: \$e');"), isEmpty);
    expect(cjkLiterals('const a = "it\'s 中";'), ['"it\'s 中"']);
  });

  test('lib 里没有硬编码的中文界面文字（待迁移文件除外）', () {
    final offenders = <String>{};
    for (final entity in Directory('lib').listSync(recursive: true)) {
      if (entity is! File) continue;
      final path = entity.path.replaceAll('\\', '/');
      if (!path.endsWith('.dart') || path.startsWith('lib/l10n/')) continue;
      if (cjkLiterals(entity.readAsStringSync()).isNotEmpty) offenders.add(path);
    }

    final unexpected = (offenders.difference(pendingFiles)).toList()..sort();
    expect(unexpected, isEmpty, reason: '这些文件出现了硬编码中文，请改用 context.l10n：\n${unexpected.join('\n')}');

    final stale = (pendingFiles.difference(offenders)).toList()..sort();
    expect(stale, isEmpty, reason: '这些文件已经没有硬编码中文，请从 pendingFiles 里删掉：\n${stale.join('\n')}');
  });
}
