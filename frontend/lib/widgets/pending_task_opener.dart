import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/task_reminder_provider.dart';
import '../services/task_reminder/reminder_rules.dart';

/// 点开通知以后去哪：任务的到任务详情页，插件的到提问页
class PendingTaskOpener extends ConsumerStatefulWidget {
  const PendingTaskOpener({super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  ConsumerState<PendingTaskOpener> createState() => _PendingTaskOpenerState();
}

class _PendingTaskOpenerState extends ConsumerState<PendingTaskOpener> {
  static const _waiting = {'/login', '/register', '/forgot-password', '/offline', '/onboarding', '/legal/reconfirm'};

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

  /// 刚跳过去的那条，和它的那一页。跳的时候可能被拦到登录页、连不上页、重新同意协议的页面，那就放回去，过了再打开
  ({String payload, String page})? _opened;

  void _open() {
    if (!mounted || _pages.currentConfiguration.isEmpty) return; // 刚启动，第一页还没定下来
    final stack = [for (final m in _pages.currentConfiguration.matches) m.matchedLocation];
    // 现在打开，下面就没有聊天页可以返回：栈里只要有登录或重新同意协议的页面，就先等着（页面上点的服务条款等也算在里面），换页会再走到这里
    if (stack.any(_waiting.contains)) {
      final opened = _opened;
      _opened = null;
      if (opened != null) ref.read(pendingTaskOpenProvider.notifier).state ??= opened.payload;
      return;
    }
    if (!stack.contains(_opened?.page)) _opened = null; // 那一页已经离开了
    final payload = ref.read(pendingTaskOpenProvider);
    if (payload == null) return;
    final pluginId = pluginIdOf(payload);
    final page = pluginId == null ? '/task/$payload' : '/ask/$pluginId';
    ref.read(pendingTaskOpenProvider.notifier).state = null; // 会马上再进来一次，所以下一行要在它后面
    _opened = (payload: payload, page: page);
    if (pluginId != null && _pages.currentConfiguration.last.matchedLocation.startsWith('/ask/')) {
      widget.router.pushReplacement(page);
    } else {
      widget.router.push(page);
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<String?>(pendingTaskOpenProvider, (_, __) => _open());
    return widget.child;
  }
}
