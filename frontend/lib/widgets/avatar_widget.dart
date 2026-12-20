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

// AI assistant avatars
@visibleForTesting
final aiAvatarOptions = <AvatarDef>[
  AvatarDef('🤖', (l) => l.avatarAiAssistant, [const Color(0xFF4F6AF0), const Color(0xFF7C3AED)]),
  AvatarDef('🦾', (l) => l.avatarRobotArm,    [const Color(0xFF0EA5E9), const Color(0xFF4F6AF0)]),
  AvatarDef('💡', (l) => l.avatarIdea,         [const Color(0xFFF59E0B), const Color(0xFFEF4444)]),
  AvatarDef('🔮', (l) => l.avatarCrystalBall,  [const Color(0xFF7C3AED), const Color(0xFFEC4899)]),
  AvatarDef('⭐', (l) => l.avatarStar,          [const Color(0xFFF59E0B), const Color(0xFFD97706)]),
  AvatarDef('🧠', (l) => l.avatarBrain,         [const Color(0xFFEC4899), const Color(0xFF7C3AED)]),
  AvatarDef('🚀', (l) => l.avatarRocket,        [const Color(0xFF0EA5E9), const Color(0xFF6366F1)]),
  AvatarDef('🌈', (l) => l.avatarRainbow,       [const Color(0xFF10B981), const Color(0xFF3B82F6)]),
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
      def: avatarOptions[index.clamp(0, avatarOptions.length - 1)],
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
      def: aiAvatarOptions[index.clamp(0, aiAvatarOptions.length - 1)],
      size: size,
      fontSize: fontSize,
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

Future<int?> showAvatarPicker(BuildContext context, {required int current}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      defs: avatarOptions,
      current: current,
      title: ctx.l10n.avatarPickUser,
    ),
  );
}

Future<int?> showAiAvatarPicker(BuildContext context, {required int current}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      defs: aiAvatarOptions,
      current: current,
      title: ctx.l10n.avatarPickAi,
    ),
  );
}

class _AvatarPickerSheet extends StatefulWidget {
  final List<AvatarDef> defs;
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
                        Text(def.name(context.l10n), style: AppText.micro.copyWith(color: isSelected ? c.primary : c.textWeak, fontWeight: isSelected ? FontWeight.w600 : FontWeight.w400), overflow: TextOverflow.ellipsis),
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
