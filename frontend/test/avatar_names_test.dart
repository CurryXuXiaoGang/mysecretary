import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/widgets/avatar_widget.dart';
import 'support/l10n_host.dart';

void main() {
  final cjk = RegExp(r'[一-鿿]');

  const assistantNames = <String, (String, String)>{
    'suit_1': ('短发眼镜', 'Bob with glasses'),
    'suit_2': ('直发', 'Straight hair'),
    'suit_3': ('丸子头', 'Hair bun'),
    'suit_4': ('中长发', 'Mid-length hair'),
    'suit_5': ('男士眼镜', 'Man with glasses'),
    'suit_6': ('男士短发', 'Man, short hair'),
    'suit_7': ('男士微卷', 'Man, wavy hair'),
    'suit_8': ('长卷发', 'Long curly hair'),
    'line_1': ('线条·圆框', 'Line art, round glasses'),
    'line_2': ('线条·清爽', 'Line art, clean'),
    'line_3': ('线条·眼镜', 'Line art, glasses'),
    'line_4': ('线条·柔和', 'Line art, soft'),
    'neutral_1': ('中性·碎发', 'Neutral, layered hair'),
    'neutral_2': ('中性·圆框', 'Neutral, round glasses'),
    'neutral_3': ('中性·黑框', 'Neutral, dark frames'),
    'brand': ('星光气泡', 'Sparkle bubble'),
    'icon_briefcase': ('公文包', 'Briefcase'),
    'icon_clock': ('时钟', 'Clock'),
    'icon_pen': ('钢笔', 'Pen'),
    'icon_laptop': ('笔记本电脑', 'Laptop'),
  };

  test('用户头像中文名称不为空', () {
    for (final def in avatarOptions) {
      expect(def.name(zhL10n), isNotEmpty);
    }
  });

  test('用户头像英文名称不为空且不含汉字', () {
    for (final def in avatarOptions) {
      final name = def.name(enL10n);
      expect(name, isNotEmpty);
      expect(cjk.hasMatch(name), isFalse, reason: 'Avatar name contains CJK: $name');
    }
  });

  test('秘书头像中文名称与设计一致', () {
    for (final def in aiAvatarOptions) {
      expect(def.name(zhL10n), assistantNames[def.id]!.$1, reason: def.id);
    }
  });

  test('秘书头像英文名称与设计一致且不含汉字', () {
    for (final def in aiAvatarOptions) {
      final name = def.name(enL10n);
      expect(name, assistantNames[def.id]!.$2, reason: def.id);
      expect(cjk.hasMatch(name), isFalse, reason: 'AI avatar name contains CJK: $name');
    }
  });
}
