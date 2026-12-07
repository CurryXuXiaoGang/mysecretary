import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../theme/app_theme.dart';

// ---------------------------------------------------------------------------
// Avatar definitions — emoji + label pairs grouped by category
// ---------------------------------------------------------------------------

class _AvatarDef {
  final String emoji;
  final String label;
  final List<Color> bgColors;
  const _AvatarDef(this.emoji, this.label, this.bgColors);
}

const _avatarDefs = [
  // 人物职业
  _AvatarDef('👩‍💻', '程序员',  [Color(0xFF4F6AF0), Color(0xFF6366F1)]),
  _AvatarDef('👨‍💻', '程序员',  [Color(0xFF4F6AF0), Color(0xFF6366F1)]),
  _AvatarDef('👩‍⚕️', '医生',    [Color(0xFF10B981), Color(0xFF34D399)]),
  _AvatarDef('👨‍⚕️', '医生',    [Color(0xFF10B981), Color(0xFF34D399)]),
  _AvatarDef('👮‍♀️', '警察',    [Color(0xFF1D4ED8), Color(0xFF3B82F6)]),
  _AvatarDef('👮‍♂️', '警察',    [Color(0xFF1D4ED8), Color(0xFF3B82F6)]),
  _AvatarDef('👩‍🍳', '厨师',    [Color(0xFFF59E0B), Color(0xFFEF4444)]),
  _AvatarDef('👨‍🍳', '厨师',    [Color(0xFFF59E0B), Color(0xFFEF4444)]),
  _AvatarDef('👩‍🎨', '艺术家',  [Color(0xFFEC4899), Color(0xFFF43F5E)]),
  _AvatarDef('👨‍🎨', '艺术家',  [Color(0xFFEC4899), Color(0xFFF43F5E)]),
  _AvatarDef('👩‍🏫', '老师',    [Color(0xFF7C3AED), Color(0xFF8B5CF6)]),
  _AvatarDef('👨‍🏫', '老师',    [Color(0xFF7C3AED), Color(0xFF8B5CF6)]),
  _AvatarDef('👩‍🚀', '宇航员',  [Color(0xFF0EA5E9), Color(0xFF6366F1)]),
  _AvatarDef('👨‍🚀', '宇航员',  [Color(0xFF0EA5E9), Color(0xFF6366F1)]),
  _AvatarDef('🧑‍🎤', '歌手',    [Color(0xFFDB2777), Color(0xFF7C3AED)]),
  _AvatarDef('🧑‍💼', '商务',    [Color(0xFF475569), Color(0xFF64748B)]),
  // 动物
  _AvatarDef('🐱', '猫咪',      [Color(0xFFF59E0B), Color(0xFFD97706)]),
  _AvatarDef('🐶', '小狗',      [Color(0xFFB45309), Color(0xFFF59E0B)]),
  _AvatarDef('🦊', '狐狸',      [Color(0xFFEA580C), Color(0xFFF97316)]),
  _AvatarDef('🐼', '熊猫',      [Color(0xFF374151), Color(0xFF6B7280)]),
  _AvatarDef('🐻', '小熊',      [Color(0xFF92400E), Color(0xFFB45309)]),
  _AvatarDef('🐨', '考拉',      [Color(0xFF6B7280), Color(0xFF9CA3AF)]),
  _AvatarDef('🦁', '狮子',      [Color(0xFFD97706), Color(0xFFF59E0B)]),
  _AvatarDef('🐯', '老虎',      [Color(0xFFEA580C), Color(0xFFD97706)]),
  _AvatarDef('🐸', '青蛙',      [Color(0xFF059669), Color(0xFF10B981)]),
  _AvatarDef('🐧', '企鹅',      [Color(0xFF1D4ED8), Color(0xFF475569)]),
  _AvatarDef('🦋', '蝴蝶',      [Color(0xFF7C3AED), Color(0xFFEC4899)]),
  _AvatarDef('🐉', '龙',        [Color(0xFF15803D), Color(0xFF059669)]),
  // 其他
  _AvatarDef('🧑', '男生',      [Color(0xFF6366F1), Color(0xFF8B5CF6)]),
  _AvatarDef('👧', '女生',      [Color(0xFFEC4899), Color(0xFF8B5CF6)]),
  _AvatarDef('🧙', '魔法师',    [Color(0xFF7C3AED), Color(0xFF4F6AF0)]),
  _AvatarDef('🦸', '超级英雄',  [Color(0xFFDC2626), Color(0xFFEF4444)]),
];

// AI assistant avatars
const _aiAvatarDefs = [
  _AvatarDef('🤖', 'AI助手',   [Color(0xFF4F6AF0), Color(0xFF7C3AED)]),
  _AvatarDef('🦾', '机械臂',   [Color(0xFF0EA5E9), Color(0xFF4F6AF0)]),
  _AvatarDef('💡', '创意',     [Color(0xFFF59E0B), Color(0xFFEF4444)]),
  _AvatarDef('🔮', '水晶球',   [Color(0xFF7C3AED), Color(0xFFEC4899)]),
  _AvatarDef('⭐', '明星',     [Color(0xFFF59E0B), Color(0xFFD97706)]),
  _AvatarDef('🧠', '大脑',     [Color(0xFFEC4899), Color(0xFF7C3AED)]),
  _AvatarDef('🚀', '火箭',     [Color(0xFF0EA5E9), Color(0xFF6366F1)]),
  _AvatarDef('🌈', '彩虹',     [Color(0xFF10B981), Color(0xFF3B82F6)]),
];

// ---------------------------------------------------------------------------
// Local storage keys
// ---------------------------------------------------------------------------

const _kUserAvatarKey = 'user_avatar_index';
const _kAiAvatarKey   = 'ai_avatar_index';

// ---------------------------------------------------------------------------
// Riverpod provider for avatar indexes
// ---------------------------------------------------------------------------

class AvatarState {
  final int userIndex;
  final int aiIndex;
  const AvatarState({this.userIndex = 0, this.aiIndex = 0});
  AvatarState copyWith({int? userIndex, int? aiIndex}) =>
      AvatarState(userIndex: userIndex ?? this.userIndex, aiIndex: aiIndex ?? this.aiIndex);
}

class AvatarNotifier extends StateNotifier<AvatarState> {
  AvatarNotifier() : super(const AvatarState()) {
    _load();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    state = AvatarState(
      userIndex: prefs.getInt(_kUserAvatarKey) ?? 0,
      aiIndex:   prefs.getInt(_kAiAvatarKey)   ?? 0,
    );
  }

  Future<void> setUserAvatar(int index) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_kUserAvatarKey, index);
    state = state.copyWith(userIndex: index);
  }

  Future<void> setAiAvatar(int index) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_kAiAvatarKey, index);
    state = state.copyWith(aiIndex: index);
  }
}

final avatarProvider = StateNotifierProvider<AvatarNotifier, AvatarState>((ref) {
  return AvatarNotifier();
});

// ---------------------------------------------------------------------------
// Render widgets
// ---------------------------------------------------------------------------

class UserAvatar extends ConsumerWidget {
  final double size;
  final double fontSize;

  const UserAvatar({super.key, this.size = 48, this.fontSize = 26});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final index = ref.watch(avatarProvider).userIndex;
    return _EmojiAvatar(
      def: _avatarDefs[index.clamp(0, _avatarDefs.length - 1)],
      size: size,
      fontSize: fontSize,
    );
  }
}

class AiAvatar extends ConsumerWidget {
  final double size;
  final double fontSize;

  const AiAvatar({super.key, this.size = 48, this.fontSize = 26});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final index = ref.watch(avatarProvider).aiIndex;
    return _EmojiAvatar(
      def: _aiAvatarDefs[index.clamp(0, _aiAvatarDefs.length - 1)],
      size: size,
      fontSize: fontSize,
    );
  }
}

class _EmojiAvatar extends StatelessWidget {
  final _AvatarDef def;
  final double size;
  final double fontSize;

  const _EmojiAvatar({required this.def, required this.size, required this.fontSize});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: Center(
        child: Text(
          def.emoji,
          style: TextStyle(fontSize: fontSize),
          strutStyle: const StrutStyle(forceStrutHeight: true, height: 1, leading: 0),
          overflow: TextOverflow.visible,
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------

Future<int?> showAvatarPicker(BuildContext context, {required int current}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      defs: _avatarDefs,
      current: current,
      title: '选择我的头像',
    ),
  );
}

Future<int?> showAiAvatarPicker(BuildContext context, {required int current}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      defs: _aiAvatarDefs,
      current: current,
      title: '选择秘书头像',
    ),
  );
}

class _AvatarPickerSheet extends StatefulWidget {
  final List<_AvatarDef> defs;
  final int current;
  final String title;

  const _AvatarPickerSheet({required this.defs, required this.current, required this.title});

  @override
  State<_AvatarPickerSheet> createState() => _AvatarPickerSheetState();
}

class _AvatarPickerSheetState extends State<_AvatarPickerSheet> {
  late int _selected;

  @override
  void initState() {
    super.initState();
    _selected = widget.current;
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final maxH = MediaQuery.of(context).size.height * 0.75;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxH),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(width: 40, height: 4, decoration: BoxDecoration(color: c.borderStrong, borderRadius: AppRadius.full)),
            const SizedBox(height: 16),
            Text(widget.title, style: AppText.heading.copyWith(color: c.textPrimary)),
            const SizedBox(height: 16),
            Flexible(
              child: GridView.builder(
                shrinkWrap: true,
                padding: const EdgeInsets.only(bottom: 8),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 4,
                  mainAxisSpacing: 14,
                  crossAxisSpacing: 14,
                  childAspectRatio: 0.82,
                ),
                itemCount: widget.defs.length,
                itemBuilder: (_, i) {
                  final def = widget.defs[i];
                  final isSelected = i == _selected;
                  return GestureDetector(
                    onTap: () => setState(() => _selected = i),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        AnimatedContainer(
                          duration: const Duration(milliseconds: 150),
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: isSelected ? c.primary : Colors.transparent,
                              width: 3,
                            ),
                          ),
                          child: _EmojiAvatar(def: def, size: 56, fontSize: 30),
                        ),
                        const SizedBox(height: 5),
                        Text(def.label, style: AppText.micro.copyWith(color: isSelected ? c.primary : c.textWeak, fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400), overflow: TextOverflow.ellipsis),
                      ],
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 16),
            SafeArea(
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => Navigator.pop(context, _selected),
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(vertical: 14),
                  ),
                  child: const Text('确认'),
                ),
              ),
            ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }
}
