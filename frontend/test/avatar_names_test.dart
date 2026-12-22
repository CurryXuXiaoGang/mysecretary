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

  const userNames = <String, (String, String)>{
    'owner_1': ('短发', 'Short hair'),
    'owner_2': ('卷发圆框', 'Curly hair, round glasses'),
    'owner_3': ('齐刘海波波头', 'Bob with bangs'),
    'owner_4': ('银发黑框', 'Silver hair, dark frames'),
    'owner_5': ('蓝西装', 'Navy blazer'),
    'owner_6': ('灰西装眼镜', 'Grey blazer, glasses'),
    'owner_7': ('长发浅灰西装', 'Long hair, light blazer'),
    'owner_8': ('翻领毛衣', 'Collared sweater'),
    'owner_9': ('墨镜', 'Sunglasses'),
    'owner_10': ('波波头墨镜', 'Bob with sunglasses'),
    'owner_11': ('银发墨镜', 'Silver hair, sunglasses'),
    'owner_12': ('方框墨镜', 'Wayfarer shades'),
  };

  test('用户头像中文名称与设计一致', () {
    for (final def in userAvatarOptions) {
      expect(def.name(zhL10n), userNames[def.id]!.$1, reason: def.id);
    }
  });

  test('用户头像英文名称与设计一致且不含汉字', () {
    for (final def in userAvatarOptions) {
      final name = def.name(enL10n);
      expect(name, userNames[def.id]!.$2, reason: def.id);
      expect(cjk.hasMatch(name), isFalse, reason: 'User avatar name contains CJK: $name');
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
