import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_localizations.dart';
import '../l10n/l10n_ext.dart';
import '../theme/app_theme.dart';

// ---------------------------------------------------------------------------
// Avatar definitions — images bundled with the app, saved by stable id
// (sources and licences: assets/images/avatars/NOTICE.md)
// ---------------------------------------------------------------------------

class AvatarDef {
  final String id;
  final String Function(AppLocalizations) name;
  const AvatarDef(this.id, this.name);

  String get asset => 'assets/images/avatars/$id.png';
}

const defaultAiAvatarId = 'suit_1';
const defaultUserAvatarId = 'owner_1';

@visibleForTesting
final aiAvatarOptions = <AvatarDef>[
  AvatarDef('suit_1', (l) => l.assistantAvatarSuit1),
  AvatarDef('suit_2', (l) => l.assistantAvatarSuit2),
  AvatarDef('suit_3', (l) => l.assistantAvatarSuit3),
  AvatarDef('suit_4', (l) => l.assistantAvatarSuit4),
  AvatarDef('suit_5', (l) => l.assistantAvatarSuit5),
  AvatarDef('suit_6', (l) => l.assistantAvatarSuit6),
  AvatarDef('suit_7', (l) => l.assistantAvatarSuit7),
  AvatarDef('suit_8', (l) => l.assistantAvatarSuit8),
  AvatarDef('line_1', (l) => l.assistantAvatarLine1),
  AvatarDef('line_2', (l) => l.assistantAvatarLine2),
  AvatarDef('line_3', (l) => l.assistantAvatarLine3),
  AvatarDef('line_4', (l) => l.assistantAvatarLine4),
  AvatarDef('neutral_1', (l) => l.assistantAvatarNeutral1),
  AvatarDef('neutral_2', (l) => l.assistantAvatarNeutral2),
  AvatarDef('neutral_3', (l) => l.assistantAvatarNeutral3),
  AvatarDef('brand', (l) => l.assistantAvatarBrand),
  AvatarDef('icon_briefcase', (l) => l.assistantAvatarIconBriefcase),
  AvatarDef('icon_clock', (l) => l.assistantAvatarIconClock),
  AvatarDef('icon_pen', (l) => l.assistantAvatarIconPen),
  AvatarDef('icon_laptop', (l) => l.assistantAvatarIconLaptop),
];

@visibleForTesting
final userAvatarOptions = <AvatarDef>[
  AvatarDef('owner_1', (l) => l.userAvatarOwner1),
  AvatarDef('owner_2', (l) => l.userAvatarOwner2),
  AvatarDef('owner_3', (l) => l.userAvatarOwner3),
  AvatarDef('owner_4', (l) => l.userAvatarOwner4),
  AvatarDef('owner_5', (l) => l.userAvatarOwner5),
  AvatarDef('owner_6', (l) => l.userAvatarOwner6),
  AvatarDef('owner_7', (l) => l.userAvatarOwner7),
  AvatarDef('owner_8', (l) => l.userAvatarOwner8),
  AvatarDef('owner_9', (l) => l.userAvatarOwner9),
  AvatarDef('owner_10', (l) => l.userAvatarOwner10),
  AvatarDef('owner_11', (l) => l.userAvatarOwner11),
  AvatarDef('owner_12', (l) => l.userAvatarOwner12),
];

AvatarDef _avatarById(List<AvatarDef> options, String? id) =>
    options.firstWhere((d) => d.id == id, orElse: () => options.first);

// ---------------------------------------------------------------------------
// Local storage keys
// ---------------------------------------------------------------------------

const _kUserAvatarKey = 'user_avatar_id';
const _kAiAvatarKey   = 'assistant_avatar_id';

// ---------------------------------------------------------------------------
// Riverpod provider for the selected avatars
// ---------------------------------------------------------------------------

class AvatarState {
  final String userId;
  final String aiId;
  const AvatarState({this.userId = defaultUserAvatarId, this.aiId = defaultAiAvatarId});
  AvatarState copyWith({String? userId, String? aiId}) =>
      AvatarState(userId: userId ?? this.userId, aiId: aiId ?? this.aiId);
}

class AvatarNotifier extends StateNotifier<AvatarState> {
  AvatarNotifier() : super(const AvatarState()) {
    _load();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    state = AvatarState(
      userId: _avatarById(userAvatarOptions, prefs.getString(_kUserAvatarKey)).id,
      aiId: _avatarById(aiAvatarOptions, prefs.getString(_kAiAvatarKey)).id,
    );
  }

  Future<void> setUserAvatar(String id) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kUserAvatarKey, id);
    state = state.copyWith(userId: id);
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

  const UserAvatar({super.key, this.size = 48});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final def = _avatarById(userAvatarOptions, ref.watch(avatarProvider).userId);
    return _ImageAvatar(def: def, size: size);
  }
}

class AiAvatar extends ConsumerWidget {
  final double size;

  const AiAvatar({super.key, this.size = 48});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final def = _avatarById(aiAvatarOptions, ref.watch(avatarProvider).aiId);
    return _ImageAvatar(def: def, size: size);
  }
}

class _ImageAvatar extends StatelessWidget {
  final AvatarDef def;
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

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------

class _PickerItem {
  final Widget avatar;
  final String label;
  const _PickerItem(this.avatar, this.label);
}

Future<String?> showUserAvatarPicker(BuildContext context, {required String current}) =>
    _showAvatarPicker(context, userAvatarOptions, current, (l) => l.avatarPickUser);

Future<String?> showAiAvatarPicker(BuildContext context, {required String current}) =>
    _showAvatarPicker(context, aiAvatarOptions, current, (l) => l.avatarPickAi);

Future<String?> _showAvatarPicker(
  BuildContext context,
  List<AvatarDef> options,
  String current,
  String Function(AppLocalizations) title,
) async {
  final currentIndex = options.indexWhere((d) => d.id == current);
  final picked = await showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _AvatarPickerSheet(
      items: [
        for (final d in options)
          _PickerItem(_ImageAvatar(def: d, size: 56), d.name(ctx.l10n)),
      ],
      current: currentIndex < 0 ? 0 : currentIndex,
      title: title(ctx.l10n),
    ),
  );
  return picked == null ? null : options[picked].id;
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
