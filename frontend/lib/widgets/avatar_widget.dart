import 'dart:async';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../l10n/app_localizations.dart';
import '../l10n/l10n_ext.dart';
import '../models/user.dart';
import '../providers/auth_provider.dart';
import '../services/api_service.dart';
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
// Local storage + account sync
// ---------------------------------------------------------------------------

// 秘书头像和用户头像各自的一套键。本机缓存按用户编号分开；
// legacyKey 是升级前全机共用的旧键，只给升级后第一个非测试账户用一次。
enum _Slot {
  ai('assistant_avatar_id', 'assistant_avatar_pending', 'assistantAvatar'),
  user('user_avatar_id', 'user_avatar_pending', 'userAvatar');

  const _Slot(this.legacyKey, this._pendingPrefix, this.apiField);
  final String legacyKey;
  final String _pendingPrefix;
  final String apiField;

  String cacheKey(String userId) => '$legacyKey:$userId';
  String pendingKey(String userId) => '$_pendingPrefix:$userId';
  List<AvatarDef> get options => this == ai ? aiAvatarOptions : userAvatarOptions;
  String? known(String? id) => options.any((d) => d.id == id) ? id : null;
  String? serverValue(AppUser u) => this == ai ? u.assistantAvatar : u.userAvatar;
}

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
  AvatarNotifier({required void Function(String userId, {String? assistantAvatar, String? userAvatar}) onSaved})
      : _onSaved = onSaved,
        super(const AvatarState());

  final void Function(String userId, {String? assistantAvatar, String? userAvatar}) _onSaved;
  final _api = ApiService();
  String? _accountId;
  // 认到这个账户时的令牌代次；和 ApiService 的对不上说明令牌已经换人，停止上传
  int _epoch = 0;
  // 键是「用户编号/字段」
  final _uploading = <String>{};

  // 当前账号的资料变了（登录、启动、回到前台、切换账户、退出）
  Future<void> accountChanged(AppUser? user) async {
    if (user?.id != _accountId) {
      _accountId = user?.id;
      _epoch = _api.accountEpoch;
      state = const AvatarState(); // 不让上一个账户的头像留在屏幕上
    }
    if (user == null) return;
    final prefs = await SharedPreferences.getInstance();
    if (!mounted || user.id != _accountId) return;
    for (final slot in _Slot.values) {
      _sync(prefs, user, slot);
    }
  }

  void _sync(SharedPreferences prefs, AppUser user, _Slot slot) {
    final cacheKey = slot.cacheKey(user.id);
    var pending = prefs.getBool(slot.pendingKey(user.id)) ?? false;
    final server = slot.serverValue(user);
    // 测试账户绝不接收这台手机升级前的选择
    final legacy = user.isTestAccount ? null : prefs.getString(slot.legacyKey);
    // 旧键归升级后第一个非测试账户：账号没记录就转成它的待上传，有记录就作废。
    // 旧后端（没有头像字段）时分不清有没有记录，先留着。
    if (legacy != null && user.hasAvatarFields) {
      if (!pending && server == null && slot.known(legacy) != null) {
        pending = true;
        unawaited(prefs.setString(cacheKey, legacy));
        unawaited(prefs.setBool(slot.pendingKey(user.id), true));
      }
      unawaited(prefs.remove(slot.legacyKey));
    }
    if (pending) {
      _show(slot, prefs.getString(cacheKey));
      unawaited(_upload(prefs, user.id, slot));
    } else if (!user.hasAvatarFields) {
      _show(slot, prefs.getString(cacheKey) ?? legacy);
    } else if (server != null) {
      unawaited(prefs.setString(cacheKey, server));
      _show(slot, server);
    } else {
      unawaited(prefs.remove(cacheKey));
      _show(slot, null);
    }
  }

  void _show(_Slot slot, String? id) {
    final def = _avatarById(slot.options, id).id;
    state = slot == _Slot.ai ? state.copyWith(aiId: def) : state.copyWith(userId: def);
  }

  Future<void> setUserAvatar(String id) => _pick(_Slot.user, id);
  Future<void> setAiAvatar(String id) => _pick(_Slot.ai, id);

  // 本机立即生效；上传在后台做，失败留着待上传标记，不打扰用户
  Future<void> _pick(_Slot slot, String id) async {
    final accountId = _accountId;
    _show(slot, id);
    if (accountId == null) return;
    final prefs = await SharedPreferences.getInstance();
    // 两个键要在同一步写进去：中间插进一次资料同步的话，会用账号上的旧值盖掉刚选的
    await Future.wait([
      prefs.setString(slot.cacheKey(accountId), id),
      prefs.setBool(slot.pendingKey(accountId), true),
    ]);
    if (!mounted || accountId != _accountId) return;
    _show(slot, id);
    unawaited(_upload(prefs, accountId, slot));
  }

  // 同一账户的同一字段同时只有一个请求在途，发完再看有没有更新的选择，所以以最后一次为准。
  // 账户或令牌一换就停：请求带的是当前账户的令牌。
  Future<void> _upload(SharedPreferences prefs, String accountId, _Slot slot) async {
    final key = '$accountId/${slot.name}';
    if (!_uploading.add(key)) return;
    String? picked() =>
        (prefs.getBool(slot.pendingKey(accountId)) ?? false) ? prefs.getString(slot.cacheKey(accountId)) : null;
    try {
      while (mounted && accountId == _accountId && _epoch == _api.accountEpoch) {
        final value = picked();
        if (value == null) break;
        var saved = false;
        try {
          final user = await _api.updateSettings({slot.apiField: value}, accountEpoch: _epoch);
          // 旧后端会丢掉不认识的字段但照样 200：返回的资料里是这个值才算存上了
          saved = user?[slot.apiField] == value;
        } catch (_) {}
        if (picked() != value) continue; // 途中又换过，发最新的
        if (!saved) break;
        unawaited(prefs.remove(slot.pendingKey(accountId)));
        if (mounted) {
          _onSaved(
            accountId,
            assistantAvatar: slot == _Slot.ai ? value : null,
            userAvatar: slot == _Slot.user ? value : null,
          );
        }
      }
    } finally {
      _uploading.remove(key);
    }
  }
}

// 只单向依赖 authProvider（它从不读这里），不会形成循环依赖
final avatarProvider = StateNotifierProvider<AvatarNotifier, AvatarState>((ref) {
  final notifier = AvatarNotifier(
    onSaved: (userId, {assistantAvatar, userAvatar}) => ref
        .read(authProvider.notifier)
        .avatarSaved(userId, assistantAvatar: assistantAvatar, userAvatar: userAvatar),
  );
  ref.listen<AppUser?>(
    authProvider.select((s) => s.user),
    (_, user) => unawaited(notifier.accountChanged(user)),
    fireImmediately: true,
  );
  return notifier;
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
