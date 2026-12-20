import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_localizations.dart';
import '../l10n/l10n_ext.dart';
import '../theme/app_theme.dart';

// ---------------------------------------------------------------------------
// Avatar definitions — emoji + label pairs grouped by category
// ---------------------------------------------------------------------------

class AvatarDef {
  final String emoji;
  final String Function(AppLocalizations) name;
  final List<Color> bgColors;
  const AvatarDef(this.emoji, this.name, this.bgColors);
}

// ignore: library_private_types_in_public_api
@visibleForTesting
final avatarOptions = <AvatarDef>[
  // 人物职业
  AvatarDef('👩‍💻', (l) => l.avatarProgrammer, [const Color(0xFF4F6AF0), const Color(0xFF6366F1)]),
  AvatarDef('👨‍💻', (l) => l.avatarProgrammer, [const Color(0xFF4F6AF0), const Color(0xFF6366F1)]),
  AvatarDef('👩‍⚕️', (l) => l.avatarDoctor,    [const Color(0xFF10B981), const Color(0xFF34D399)]),
  AvatarDef('👨‍⚕️', (l) => l.avatarDoctor,    [const Color(0xFF10B981), const Color(0xFF34D399)]),
  AvatarDef('👮‍♀️', (l) => l.avatarPolice,    [const Color(0xFF1D4ED8), const Color(0xFF3B82F6)]),
  AvatarDef('👮‍♂️', (l) => l.avatarPolice,    [const Color(0xFF1D4ED8), const Color(0xFF3B82F6)]),
  AvatarDef('👩‍🍳', (l) => l.avatarChef,      [const Color(0xFFF59E0B), const Color(0xFFEF4444)]),
  AvatarDef('👨‍🍳', (l) => l.avatarChef,      [const Color(0xFFF59E0B), const Color(0xFFEF4444)]),
  AvatarDef('👩‍🎨', (l) => l.avatarArtist,    [const Color(0xFFEC4899), const Color(0xFFF43F5E)]),
  AvatarDef('👨‍🎨', (l) => l.avatarArtist,    [const Color(0xFFEC4899), const Color(0xFFF43F5E)]),
  AvatarDef('👩‍🏫', (l) => l.avatarTeacher,   [const Color(0xFF7C3AED), const Color(0xFF8B5CF6)]),
  AvatarDef('👨‍🏫', (l) => l.avatarTeacher,   [const Color(0xFF7C3AED), const Color(0xFF8B5CF6)]),
  AvatarDef('👩‍🚀', (l) => l.avatarAstronaut, [const Color(0xFF0EA5E9), const Color(0xFF6366F1)]),
  AvatarDef('👨‍🚀', (l) => l.avatarAstronaut, [const Color(0xFF0EA5E9), const Color(0xFF6366F1)]),
  AvatarDef('🧑‍🎤', (l) => l.avatarSinger,   [const Color(0xFFDB2777), const Color(0xFF7C3AED)]),
  AvatarDef('🧑‍💼', (l) => l.avatarBusiness, [const Color(0xFF475569), const Color(0xFF64748B)]),
  // 动物
  AvatarDef('🐱', (l) => l.avatarCat,       [const Color(0xFFF59E0B), const Color(0xFFD97706)]),
  AvatarDef('🐶', (l) => l.avatarDog,       [const Color(0xFFB45309), const Color(0xFFF59E0B)]),
  AvatarDef('🦊', (l) => l.avatarFox,       [const Color(0xFFEA580C), const Color(0xFFF97316)]),
  AvatarDef('🐼', (l) => l.avatarPanda,     [const Color(0xFF374151), const Color(0xFF6B7280)]),
  AvatarDef('🐻', (l) => l.avatarBear,      [const Color(0xFF92400E), const Color(0xFFB45309)]),
  AvatarDef('🐨', (l) => l.avatarKoala,     [const Color(0xFF6B7280), const Color(0xFF9CA3AF)]),
  AvatarDef('🦁', (l) => l.avatarLion,      [const Color(0xFFD97706), const Color(0xFFF59E0B)]),
  AvatarDef('🐯', (l) => l.avatarTiger,     [const Color(0xFFEA580C), const Color(0xFFD97706)]),
  AvatarDef('🐸', (l) => l.avatarFrog,      [const Color(0xFF059669), const Color(0xFF10B981)]),
  AvatarDef('🐧', (l) => l.avatarPenguin,   [const Color(0xFF1D4ED8), const Color(0xFF475569)]),
  AvatarDef('🦋', (l) => l.avatarButterfly, [const Color(0xFF7C3AED), const Color(0xFFEC4899)]),
  AvatarDef('🐉', (l) => l.avatarDragon,    [const Color(0xFF15803D), const Color(0xFF059669)]),
  // 其他
  AvatarDef('🧑', (l) => l.avatarBoy,       [const Color(0xFF6366F1), const Color(0xFF8B5CF6)]),
  AvatarDef('👧', (l) => l.avatarGirl,      [const Color(0xFFEC4899), const Color(0xFF8B5CF6)]),
  AvatarDef('🧙', (l) => l.avatarWizard,    [const Color(0xFF7C3AED), const Color(0xFF4F6AF0)]),
  AvatarDef('🦸', (l) => l.avatarSuperhero, [const Color(0xFFDC2626), const Color(0xFFEF4444)]),
];

// 秘书头像：随 App 打包的图片，按稳定标识保存（来源和授权见 assets/images/avatars/NOTICE.md）
class AssistantAvatarDef {
  final String id;
  final String Function(AppLocalizations) name;
  const AssistantAvatarDef(this.id, this.name);

  String get asset => 'assets/images/avatars/$id.png';
}

const defaultAiAvatarId = 'suit_1';

@visibleForTesting
final aiAvatarOptions = <AssistantAvatarDef>[
  AssistantAvatarDef('suit_1', (l) => l.assistantAvatarSuit1),
  AssistantAvatarDef('suit_2', (l) => l.assistantAvatarSuit2),
  AssistantAvatarDef('suit_3', (l) => l.assistantAvatarSuit3),
  AssistantAvatarDef('suit_4', (l) => l.assistantAvatarSuit4),
  AssistantAvatarDef('suit_5', (l) => l.assistantAvatarSuit5),
  AssistantAvatarDef('suit_6', (l) => l.assistantAvatarSuit6),
  AssistantAvatarDef('suit_7', (l) => l.assistantAvatarSuit7),
  AssistantAvatarDef('suit_8', (l) => l.assistantAvatarSuit8),
  AssistantAvatarDef('line_1', (l) => l.assistantAvatarLine1),
  AssistantAvatarDef('line_2', (l) => l.assistantAvatarLine2),
  AssistantAvatarDef('line_3', (l) => l.assistantAvatarLine3),
  AssistantAvatarDef('line_4', (l) => l.assistantAvatarLine4),
  AssistantAvatarDef('neutral_1', (l) => l.assistantAvatarNeutral1),
  AssistantAvatarDef('neutral_2', (l) => l.assistantAvatarNeutral2),
  AssistantAvatarDef('neutral_3', (l) => l.assistantAvatarNeutral3),
  AssistantAvatarDef('brand', (l) => l.assistantAvatarBrand),
  AssistantAvatarDef('icon_briefcase', (l) => l.assistantAvatarIconBriefcase),
  AssistantAvatarDef('icon_clock', (l) => l.assistantAvatarIconClock),
  AssistantAvatarDef('icon_pen', (l) => l.assistantAvatarIconPen),
  AssistantAvatarDef('icon_laptop', (l) => l.assistantAvatarIconLaptop),
];

AssistantAvatarDef _assistantAvatarById(String? id) =>
    aiAvatarOptions.firstWhere((d) => d.id == id, orElse: () => aiAvatarOptions.first);

// ---------------------------------------------------------------------------
// Local storage keys
// ---------------------------------------------------------------------------

const _kUserAvatarKey = 'user_avatar_index';
const _kAiAvatarKey   = 'assistant_avatar_id';

// ---------------------------------------------------------------------------
// Riverpod provider for the selected avatars
// ---------------------------------------------------------------------------

class AvatarState {
  final int userIndex;
  final String aiId;
  const AvatarState({this.userIndex = 0, this.aiId = defaultAiAvatarId});
  AvatarState copyWith({int? userIndex, String? aiId}) =>
      AvatarState(userIndex: userIndex ?? this.userIndex, aiId: aiId ?? this.aiId);
}

class AvatarNotifier extends StateNotifier<AvatarState> {
  AvatarNotifier() : super(const AvatarState()) {
    _load();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    state = AvatarState(
      userIndex: prefs.getInt(_kUserAvatarKey) ?? 0,
      aiId: _assistantAvatarById(prefs.getString(_kAiAvatarKey)).id,
    );
  }

  Future<void> setUserAvatar(int index) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_kUserAvatarKey, index);
    state = state.copyWith(userIndex: index);
  }

  Future<void> setAiAvatar(String id) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kAiAvatarKey, id);
    state = state.copyWith(aiId: id);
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
      def: avatarOptions[index.clamp(0, avatarOptions.length - 1)],
      size: size,
      fontSize: fontSize,
    );
  }
}

class AiAvatar extends ConsumerWidget {
  final double size;

  const AiAvatar({super.key, this.size = 48});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final def = _assistantAvatarById(ref.watch(avatarProvider).aiId);
    return _ImageAvatar(def: def, size: size);
  }
}

class _ImageAvatar extends StatelessWidget {
  final AssistantAvatarDef def;
  final double size;

  const _ImageAvatar({required this.def, required this.size});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: ClipOval(
        child: Image.asset(def.asset, width: size, height: size, fit: BoxFit.cover),
      ),
    );
  }
}

class _EmojiAvatar extends StatelessWidget {
  final AvatarDef def;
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

class _PickerItem {
  final Widget avatar;
  final String label;
  const _PickerItem(this.avatar, this.label);
}

Future<int?> showAvatarPicker(BuildContext context, {required int current}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      items: [
        for (final d in avatarOptions)
          _PickerItem(_EmojiAvatar(def: d, size: 56, fontSize: 30), d.name(ctx.l10n)),
      ],
      current: current,
      title: ctx.l10n.avatarPickUser,
    ),
  );
}

Future<String?> showAiAvatarPicker(BuildContext context, {required String current}) async {
  final currentIndex = aiAvatarOptions.indexWhere((d) => d.id == current);
  final picked = await showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      items: [
        for (final d in aiAvatarOptions)
          _PickerItem(_ImageAvatar(def: d, size: 56), d.name(ctx.l10n)),
      ],
      current: currentIndex < 0 ? 0 : currentIndex,
      title: ctx.l10n.avatarPickAi,
    ),
  );
  return picked == null ? null : aiAvatarOptions[picked].id;
}

class _AvatarPickerSheet extends StatefulWidget {
  final List<_PickerItem> items;
  final int current;
  final String title;

  const _AvatarPickerSheet({required this.items, required this.current, required this.title});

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
                  childAspectRatio: 0.76,
                ),
                itemCount: widget.items.length,
                itemBuilder: (_, i) {
                  final item = widget.items[i];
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
                          child: item.avatar,
                        ),
                        const SizedBox(height: 5),
                        Flexible(
                          child: Text(item.label, textAlign: TextAlign.center, maxLines: 2, style: AppText.micro.copyWith(color: isSelected ? c.primary : c.textWeak, fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400), overflow: TextOverflow.ellipsis),
                        ),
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
                  child: Text(context.l10n.commonConfirm),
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
