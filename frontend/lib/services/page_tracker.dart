import 'package:go_router/go_router.dart';
import 'analytics/usage.dart';

/// 进程内的当前页面模板（如 /task/:id），只有模板，不含编号
class PageTracker {
  PageTracker._();

  static final _template = RegExp(r'^/[A-Za-z0-9_:/-]{0,60}$');
  static GoRouter? _router;
  static String _current = '/';

  static String get current => _current;

  /// 跟着这个路由实例走；换了实例时摘掉旧的监听，同一个实例不重复挂
  static void attach(GoRouter router) {
    if (identical(router, _router)) return;
    _router?.routerDelegate.removeListener(_update);
    _router = router;
    router.routerDelegate.addListener(_update);
  }

  static void _update() {
    final delegate = _router!.routerDelegate;
    final config = delegate.currentConfiguration;
    // 不存在的路径：没有任何匹配，只带一个错误
    if (config.isError) {
      _current = '/';
      return;
    }
    if (config.isEmpty) return;
    // 不用 currentConfiguration.fullPath：push 打开的页面不算在里面
    final path = delegate.state.fullPath ?? '';
    _current = _template.hasMatch(path) ? path : '/';
    Usage.tracker?.pageChanged(_current);
  }
}
