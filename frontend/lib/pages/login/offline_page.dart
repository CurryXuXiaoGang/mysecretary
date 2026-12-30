import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/auth_provider.dart';
import '../../theme/app_theme.dart';
import 'auth_widgets.dart';

/// 启动的那几秒里离开过又回来了：这一页一出来就自己连，和停在这一页时切回来一样
final reconnectOnOpenProvider = StateProvider<bool>((_) => false);

/// 打开 App 时没连上、登录还在：停在这里等，不让人以为被退出了。连上以后由路由守卫带走
class OfflinePage extends ConsumerStatefulWidget {
  const OfflinePage({super.key});

  @override
  ConsumerState<OfflinePage> createState() => _OfflinePageState();
}

class _OfflinePageState extends ConsumerState<OfflinePage> with WidgetsBindingObserver {
  bool _connecting = false;
  int _left = 0; // 还要连几次

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (!ref.read(reconnectOnOpenProvider)) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(reconnectOnOpenProvider.notifier).state = false; // 只这一次
      _connect(tries: 5);
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // 多半是去开网络了。刚打开的那几秒还不通，所以多试几次；只是拉下控制中心关掉飞行模式的也算
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _connect(tries: 5);
  }

  Future<void> _connect({int tries = 1}) async {
    _left = tries;
    if (_connecting) return; // 正在连的时候又切回来（多半是换了网络）：接着这一轮往后数，不同时连两轮
    setState(() => _connecting = true);
    while (_left > 0) {
      _left--;
      await ref.read(authProvider.notifier).checkAuth();
      if (!mounted || ref.read(authProvider).offline == null) return; // 有结果了，马上换页，一直转着就行
      if (_left > 0) await Future<void>.delayed(const Duration(seconds: 2));
      if (!mounted) return;
    }
    setState(() => _connecting = false);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return AuthScaffold(
      children: [
        Icon(Icons.assistant, size: 72, color: c.primary),
        const SizedBox(height: 16),
        Text(l.offlineTitle, textAlign: TextAlign.center, style: AppText.title.copyWith(color: c.textPrimary)),
        const SizedBox(height: 8),
        Text(
          ref.watch(authProvider.select((s) => s.offline)) ?? '',
          textAlign: TextAlign.center,
          style: AppText.body.copyWith(color: c.textSecondary),
        ),
        const SizedBox(height: 16),
        Text(l.offlineKept, textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
        const SizedBox(height: 24),
        SizedBox(
          height: 52,
          child: ElevatedButton(
            key: const Key('offline-retry'),
            style: ElevatedButton.styleFrom(disabledBackgroundColor: c.primary), // 要转好一阵，灰底上看不见圈
            onPressed: _connecting ? null : _connect,
            child: _connecting
                ? SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: c.onPrimary))
                : Text(l.commonRetry),
          ),
        ),
      ],
    );
  }
}
