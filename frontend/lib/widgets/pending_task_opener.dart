import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/task_reminder_provider.dart';
import '../services/task_reminder/reminder_rules.dart';

/// 点开通知以后去哪：任务的到任务详情页，插件的到提问页
class PendingTaskOpener extends ConsumerStatefulWidget {
  const PendingTaskOpener(
      {super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  ConsumerState<PendingTaskOpener> createState() => _PendingTaskOpenerState();
}

class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
  static const _waiting = {
    '/login',
    '/register',
    '/forgot-password',
    '/onboarding',
    '/legal/reconfirm'
  };

  GoRouterDelegate get _pages => widget.router.routerDelegate;

  @override
  void initState() {
    super.initState();
    _pages.addListener(_open);
  }

  @override
  void didUpdateWidget(PendingTaskOpener old) {
    super.didUpdateWidget(old);
    if (old.router == widget.router) return;
    old.router.routerDelegate.removeListener(_open);
    _pages.addListener(_open);
  }

  @override
  void dispose() {
    _pages.removeListener(_open);
    super.dispose();
  }

  void _open() {
    if (!mounted) return;
    final payload = ref.read(pendingTaskOpenProvider);
    if (payload == null || _pages.currentConfiguration.isEmpty)
      return; // 刚启动，第一页还没定下来
    final stack = [
      for (final m in _pages.currentConfiguration.matches) m.matchedLocation
    ];
    // 现在打开，下面就没有聊天页可以返回：栈里只要有登录或重新同意协议的页面，就先等着（页面上点的服务条款等也算在里面），换页会再走到这里
    if (stack.any(_waiting.contains)) return;
    ref.read(pendingTaskOpenProvider.notifier).state = null;
    final pluginId = pluginIdOf(payload);
    if (pluginId == null) {
      widget.router.push('/task/$payload');
      return;
    }
    // 提问页上去了别的页（比如余额页）再点的：先退回到那一页，再换成新的，返回一次就回到点开之前那一页
    if (stack.any((l) => l.startsWith('/ask/'))) {
      while (!_pages.currentConfiguration.last.matchedLocation
              .startsWith('/ask/') &&
          widget.router.canPop()) {
        widget.router.pop();
      }
    }
    if (_pages.currentConfiguration.last.matchedLocation.startsWith('/ask/')) {
      widget.router.pushReplacement('/ask/$pluginId');
    } else {
      widget.router.push('/ask/$pluginId');
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<String?>(pendingTaskOpenProvider, (_, __) => _open());
    return widget.child;
  }
}
