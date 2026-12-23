import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../l10n/l10n_ext.dart';
import '../providers/auth_provider.dart';
import '../theme/app_theme.dart';

// 测试模式下每个登录后的页面顶部都有的常驻横条（user/test-account-mode）。
// 放在 MaterialApp.router 的 builder 里，所以连 ShellRoute 之外的二级页也有；
// 它在 Navigator 之上，拿不到 GoRouter.of(context)，所以路由器从外面传进来。
class TestModeBanner extends ConsumerWidget {
  const TestModeBanner({super.key, required this.router, required this.child});

  final GoRouter router;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isTest = ref.watch(authProvider.select((s) => s.user?.isTestAccount ?? false));
    if (!isTest) return child;
    final c = context.colors;
    final l = context.l10n;
    return Column(
      children: [
        ColoredBox(
          color: c.background,
          child: Material(
            color: c.warningSoft,
            child: Container(
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: c.border))),
              padding: EdgeInsets.fromLTRB(16, MediaQuery.paddingOf(context).top + 8, 16, 8),
              child: Row(
                children: [
                  Icon(Icons.warning_amber_rounded, size: 16, color: c.warning),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l.testBannerText,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppText.caption.copyWith(color: c.textPrimary),
                    ),
                  ),
                  const SizedBox(width: 8),
                  InkWell(
                    onTap: () => _switchBack(ref),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Text(l.testBannerSwitchBack, style: AppText.captionStrong.copyWith(color: c.primary)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: child)),
      ],
    );
  }

  Future<void> _switchBack(WidgetRef ref) async {
    final auth = ref.read(authProvider.notifier);
    if (await auth.switchBack()) {
      router.go('/chat');
    } else {
      // 没有可切回的令牌：退出登录，免得困在测试账户里；路由守卫会把用户带到登录页
      await auth.logout();
    }
  }
}
