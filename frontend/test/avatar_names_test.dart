import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/widgets/avatar_widget.dart';
import 'support/l10n_host.dart';

void main() {
  final cjk = RegExp(r'[一-鿿]');

  test('所有头像中文名称不为空', () {
    for (final def in avatarOptions) {
      expect(def.name(zhL10n), isNotEmpty);
    }
    for (final def in aiAvatarOptions) {
      expect(def.name(zhL10n), isNotEmpty);
    }
  });

  test('所有头像英文名称不为空且不含汉字', () {
    for (final def in avatarOptions) {
      final name = def.name(enL10n);
      expect(name, isNotEmpty);
      expect(cjk.hasMatch(name), isFalse, reason: 'Avatar name contains CJK: $name');
    }
    for (final def in aiAvatarOptions) {
      final name = def.name(enL10n);
      expect(name, isNotEmpty);
      expect(cjk.hasMatch(name), isFalse, reason: 'AI avatar name contains CJK: $name');
    }
  });
}
