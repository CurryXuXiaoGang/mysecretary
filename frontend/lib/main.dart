import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'services/analytics/usage.dart';
import 'services/analytics/usage_setup.dart';
import 'services/api_service.dart';
import 'services/crash/crash_reporter.dart';
import 'services/crash/native_crash.dart';
import 'services/page_tracker.dart';
import 'services/legal_service.dart';
import 'providers/app_return_provider.dart';
import 'providers/auth_provider.dart';
import 'providers/calendar_provider.dart';
import 'providers/chat_provider.dart';
import 'providers/plugins_provider.dart';
import 'providers/task_reminder_provider.dart';
import 'services/task_reminder/task_reminder_scheduler.dart';
import 'widgets/pending_task_opener.dart';
import 'widgets/test_mode_banner.dart';
import 'widgets/avatar_widget.dart';
import 'providers/billing_provider.dart';
import 'providers/legal_provider.dart';
import 'l10n/app_localizations.dart';
import 'providers/language_provider.dart';
import 'pages/login/login_page.dart';
import 'pages/login/register_page.dart';
import 'pages/login/forgot_password_page.dart';
import 'pages/login/offline_page.dart';
import 'pages/onboarding/onboarding_page.dart';
import 'pages/chat/chat_page.dart';
import 'pages/calendar/calendar_page.dart';
import 'pages/settings/settings_page.dart';
import 'pages/billing/billing_page.dart';
import 'pages/calendar/task_detail_page.dart';
import 'pages/about/about_page.dart';
import 'pages/feedback/feedback_page.dart';
import 'pages/feedback/feedback_submit.dart';
import 'pages/legal/legal_page.dart';
import 'pages/legal/legal_reconfirm_page.dart';
import 'pages/plugins/plugin_ask_page.dart';
import 'pages/plugins/plugin_page.dart';
import 'pages/plugins/plugin_list_page.dart';
import 'pages/plugins/plugin_detail_page.dart';
import 'pages/plugins/plugin_builder_page.dart';
import 'pages/plugins/plugin_remote_page.dart';
import 'pages/review/review_page.dart';
import 'pages/settings/plugins_manage_page.dart';
import 'widgets/main_scaffold.dart';
import 'theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // 放在别的初始化之前，启动阶段的错误也能报
  final crashPlatform = crashPlatformName(release: kReleaseMode, web: kIsWeb, target: defaultTargetPlatform);
  final usage = startUsage(crashPlatform); // 和崩溃上报一样，只在手机上的发布版开
  if (crashPlatform != null) {
    final reporter = CrashReporter(platform: crashPlatform);
    installCrashReporting(reporter, collectPrevious: () async {
      await usage; // 上次的崩溃也要记进使用统计
      await collectNativeCrashes(reporter);
    });
  }
  await usage;

  final container = ProviderContainer();
  ApiService().init(
    onSessionExpired: () => container.read(authProvider.notifier).sessionExpired(),
    onTestSessionLost: () => container.read(authProvider.notifier).testSessionLost(),
  );
  followUsageAccount(container);
  await container.read(languageProvider.notifier).load();

  await initReminders(container, TaskReminderScheduler.shared);

  await restoreSignIn(container);
  if (container.read(authProvider).isLoggedIn) {
    container.read(billingProvider.notifier).load();
    container.read(legalProvider.notifier).fetchVersion();
  }

  runApp(UncontrolledProviderScope(container: container, child: const MySecretaryApp()));
}

/// 用本地保存的 token 恢复登录态，路由守卫第一次判断时才有正确结果；
/// token 已失效（过期、改密、旧的微信账号）时 checkAuth 会落到未登录，路由回到登录页；登录还在、只是没连上的到「连不上」页
Future<void> restoreSignIn(ProviderContainer container) async {
  // 还停在启动画面就离开过又回来了，多半是去开网络：「连不上」页一出来就自己再连。
  // 刚打开时系统也要说一次「到前台了」，常常这时候才说到，所以第一次不算
  var opened = WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed, returned = false;
  final watch = AppLifecycleListener(onResume: () => opened ? returned = true : opened = true);
  await container.read(authProvider.notifier).checkAuth();
  watch.dispose();
  container.read(reconnectOnOpenProvider.notifier).state = returned;
}

/// 接上通知：点了哪一条先记着，页面准备好以后由 PendingTaskOpener 打开
Future<void> initReminders(ProviderContainer container, TaskReminderScheduler reminders) async {
  String? launched;
  try {
    await reminders.init(onTap: (payload) {
      Usage.tracker?.reminderTapped(payload);
      container.read(pendingTaskOpenProvider.notifier).state = payload;
    });
    launched = await reminders.launchPayload();
    container.read(pendingTaskOpenProvider.notifier).state = launched;
  } catch (e) {
    debugPrint('任务通知初始化失败: $e');
  }
  Usage.tracker?.opened(payload: launched);
}

class MySecretaryApp extends ConsumerStatefulWidget {
  final String initialLocation;

  const MySecretaryApp({super.key, this.initialLocation = '/chat'});

  @override
  ConsumerState<MySecretaryApp> createState() => _MySecretaryAppState();
}

class _MySecretaryAppState extends ConsumerState<MySecretaryApp> with WidgetsBindingObserver {
  bool _away = false; // 真的切走了：到过后台。只是拉下通知栏、弹系统窗口的不算
  int _returns = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    ref.read(avatarProvider); // 一启动就跟着账号同步头像，不等第一个头像控件出现
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycleState) {
    final signedIn = ref.read(authProvider).isLoggedIn;
    if (lifecycleState == AppLifecycleState.hidden) {
      _away = true;
      if (signedIn) ref.read(chatProvider.notifier).goingAway();
    }
    if (lifecycleState != AppLifecycleState.resumed) return;
    final back = _away;
    _away = false;
    if (!signedIn) return;
    if (back) {
      ref.read(chatProvider.notifier).cameBack();
      _comeBack(); // ignore: discarded_futures
    } else {
      ref.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
      ref.read(authProvider.notifier).refreshProfile(); // ignore: discarded_futures
    }
  }

  /// 先确认还是同一个人登录着，再重取。刚唤醒的那几秒网络常常还没通，多试几次
  Future<void> _comeBack() async {
    final turn = ++_returns;
    final id = ref.read(authProvider).user?.id;
    bool over() => !mounted || turn != _returns || ref.read(authProvider).user?.id != id; // 又切走过一次的，由后一次管
    for (var tries = 0; tries < 4; tries++) {
      if (tries > 0) await Future<void>.delayed(const Duration(seconds: 2));
      if (over()) return;
      final fresh = await ref.read(authProvider.notifier).refreshProfile();
      if (over()) return;
      if (!fresh) continue;
      ref.read(billingProvider.notifier).load(); // ignore: discarded_futures
      ref.read(pluginsProvider.notifier).load(); // ignore: discarded_futures
      ref.read(chatProvider.notifier).refresh(); // ignore: discarded_futures
      ref.read(calendarProvider.notifier).comeBack(); // ignore: discarded_futures
      ref.read(appReturnsProvider.notifier).state++;
      return;
    }
  }

  @override
  Widget build(BuildContext context) {
    // 登录态从"已登录"变成"未登录"（比如会话在别处被撤销），或者从「连不上」变成有了结果时，
    // 让路由重新判断一次；否则要等下一次页面跳转，用户才会被带走。
    final authChanged = ValueNotifier<int>(0);

    // Pre-warm billing and legal version data as soon as user is logged in.
    ref.listen(authProvider, (prev, next) {
      if (next.isLoggedIn && !(prev?.isLoggedIn ?? false)) {
        ref.read(billingProvider.notifier).load();
        ref.read(legalProvider.notifier).fetchVersion();
      }
      final signedOut = !next.isLoggedIn && (prev?.isLoggedIn ?? false);
      if (signedOut || (prev?.offline == null) != (next.offline == null)) authChanged.value++;
    });

    final router = GoRouter(
      refreshListenable: authChanged,
      initialLocation: widget.initialLocation,
      redirect: (context, state) async {
        final authState = ref.read(authProvider);
        final loc = state.uri.path;
        if (!authState.isLoggedIn) {
          if (authState.offline != null) return loc == '/offline' ? null : '/offline';
          // 未登录也要能打开登录、注册、找回密码和两份协议
          const publicPaths = {'/login', '/register', '/forgot-password', '/legal/terms', '/legal/privacy'};
          return publicPaths.contains(loc) ? null : '/login';
        }

        if (loc == '/offline') return '/chat'; // 连上了

        // Allow legal pages through without version check to avoid loops.
        if (loc.startsWith('/legal') || loc == '/onboarding') return null;

        // Compare both versions from SharedPreferences so the check is
        // immune to the async fetchVersion() not having resolved yet.
        final legalService = LegalService();
        final latestKnown = await legalService.getLatestKnownTermsVersion();
        final localAgreed = await legalService.getLocalAgreedVersion();
        if (latestKnown != null && localAgreed != latestKnown) {
          return '/legal/reconfirm';
        }

        return null;
      },
      routes: [
        GoRoute(
          path: '/login',
          builder: (ctx, state) => const LoginPage(),
        ),
        GoRoute(
          path: '/register',
          builder: (ctx, state) => const RegisterPage(),
        ),
        GoRoute(
          path: '/forgot-password',
          builder: (ctx, state) => const ForgotPasswordPage(),
        ),
        GoRoute(
          path: '/offline',
          builder: (ctx, state) => const OfflinePage(),
        ),
        GoRoute(
          path: '/onboarding',
          builder: (ctx, state) => const OnboardingPage(),
        ),
        ShellRoute(
          builder: (ctx, state, child) => MainScaffold(child: child),
          routes: [
            GoRoute(
              path: '/chat',
              builder: (ctx, state) => const ChatPage(),
            ),
            GoRoute(
              path: '/calendar',
              builder: (ctx, state) => const CalendarPage(),
            ),
            GoRoute(
              path: '/settings',
              builder: (ctx, state) => const SettingsPage(),
            ),
          ],
        ),
        GoRoute(
          path: '/billing',
          builder: (ctx, state) => const BillingPage(),
        ),
        GoRoute(
          path: '/task/:id',
          builder: (ctx, state) => TaskDetailPage(taskId: state.pathParameters['id']!),
        ),
        GoRoute(
          path: '/review',
          builder: (ctx, state) => ReviewPage.fromQuery(state.uri.queryParameters),
        ),
        GoRoute(
          path: '/about',
          builder: (ctx, state) => const AboutPage(),
        ),
        GoRoute(
          path: '/feedback',
          builder: (ctx, state) => const FeedbackPage(submit: submitFeedbackFromDevice),
        ),
        GoRoute(
          path: '/legal/terms',
          builder: (ctx, state) => const LegalPage(type: LegalType.terms),
        ),
        GoRoute(
          path: '/legal/privacy',
          builder: (ctx, state) => const LegalPage(type: LegalType.privacy),
        ),
        GoRoute(
          path: '/legal/reconfirm',
          builder: (ctx, state) => const LegalReconfirmPage(),
        ),
        GoRoute(
          path: '/ask/:id',
          builder: (ctx, state) => PluginAskPage(
            key: ValueKey(state.pageKey), // 换成另一条提醒时从头开始
            pluginId: state.pathParameters['id']!,
          ),
        ),
        GoRoute(
          path: '/plugin/:id',
          builder: (ctx, state) => PluginPageScreen(pluginId: state.pathParameters['id']!),
        ),
        GoRoute(
          path: '/plugins',
          builder: (ctx, state) => const PluginListPage(),
        ),
        GoRoute(
          path: '/plugins/new',
          // 接外部服务用同一个页面模板，带 ?remote=1
          builder: (ctx, state) => state.uri.queryParameters.containsKey('remote') ? const PluginRemotePage() : const PluginBuilderPage(),
        ),
        GoRoute(
          path: '/plugins/:id/edit',
          builder: (ctx, state) => PluginBuilderPage(
            pluginId: state.pathParameters['id']!,
          ),
        ),
        GoRoute(
          path: '/plugins/:id',
          builder: (ctx, state) => PluginDetailPage(pluginId: state.pathParameters['id']!),
        ),
        GoRoute(
          path: '/settings/plugins',
          builder: (ctx, state) => const PluginsManagePage(),
        ),
      ],
    );
    PageTracker.attach(router);

    return Consumer(
      builder: (context, ref, _) => MaterialApp.router(
        onGenerateTitle: (context) => AppLocalizations.of(context).appName,
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light,
        darkTheme: AppTheme.dark,
        themeMode: ThemeMode.system,
        locale: ref.watch(languageProvider).locale,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        routerConfig: router,
        builder: (context, child) => TestModeBanner(
          router: router,
          child: PendingTaskOpener(router: router, child: child ?? const SizedBox.shrink()),
        ),
      ),
    );
  }
}
