import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/task.dart';
import '../../providers/app_return_provider.dart';
import '../../providers/chat_provider.dart';
import '../../providers/auth_provider.dart';
import '../../providers/calendar_provider.dart';
import '../../providers/voice_reply_provider.dart';
import '../../services/api_service.dart';
import '../../widgets/avatar_widget.dart';
import '../../theme/app_theme.dart';
import '../../widgets/main_scaffold.dart';
import '../billing/open_billing.dart';
import 'assistant_title.dart';
import 'greetings.dart';
import 'widgets/chat_composer.dart';
import 'widgets/chat_message_list.dart';
import 'widgets/chat_speaker.dart';
import 'widgets/copy_hint_host.dart';
import 'widgets/insufficient_credits_banner.dart';
import 'widgets/plugin_drawer.dart';
import '../../providers/plugins_provider.dart';
import '../../services/plugin_daily_cards.dart';

class ChatPage extends ConsumerStatefulWidget {
  const ChatPage({super.key});

  @override
  ConsumerState<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends ConsumerState<ChatPage> {
  final _scrollController = ScrollController();
  bool _owesGreeting = false; // 该问候的时候被别的页面盖着，露出来再说

  @override
  void initState() {
    super.initState();
    chatTabSelectedNotifier.addListener(_onChatTabSelected);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _onPageOpen();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!TickerMode.valuesOf(context).enabled || !_owesGreeting) return;
    _owesGreeting = false;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _greet();
    });
  }

  void _onChatTabSelected() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _scrollToBottom();
    });
  }

  @override
  void dispose() {
    chatTabSelectedNotifier.removeListener(_onChatTabSelected);
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _onPageOpen() async {
    final chat = ref.read(chatProvider.notifier);
    await chat.loadHistory(refresh: true);
    if (!mounted) return;

    // 触发日历同步
    ref.read(calendarProvider.notifier).syncFromChat();

    await _greet();
  }

  // 从后台切回来：等最新的记录取好（main.dart 叫它取的），再和重新打开时一样看该不该问候、出卡片
  Future<void> _onReturn() async {
    await ref.read(chatProvider.notifier).refreshed;
    if (mounted) await _greet();
  }

  Future<void> _greet() async {
    // 被任务详情这些页面盖着：用户看不到，等回到聊天页再说
    if (!TickerMode.valuesOf(context).enabled) {
      _owesGreeting = true;
      return;
    }

    // 三段式时间感知问候
    await _checkAndSendGreeting();

    // 每日插件卡片（问候之后，失败不影响聊天）
    await _loadPluginDailyCards();
  }

  Future<void> _checkAndSendGreeting() async {
    final l = context.l10n;
    final chat = ref.read(chatProvider.notifier);
    final resets = chat.resets;
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    final user = ref.read(authProvider).user;
    if (user == null) return;

    final due = dueGreeting(
      DateTime.now(),
      morning: user.morningGreetingTime,
      night: user.nightSummaryTime,
      said: (key) => prefs.getBool(key) ?? false,
    );
    if (due == null) return;
    final String text;
    switch (due.kind) {
      case Greeting.evening:
        text = eveningGreeting(l);
      case Greeting.progress:
        text = progressGreeting(l);
      case Greeting.morning:
        final List<Task> tasks;
        try {
          tasks = await ApiService().getTodayTasks();
        } catch (e) {
          debugPrint('早上的问候没取到今天的任务: $e');
          return; // 没说成，不算说过
        }
        text = tasks.isEmpty ? morningEmptyGreeting(l) : morningGreeting(l, tasks);
    }
    // 等的时候换了账户、清空了测试数据，就不说了；另一次已经说过的，也不再说
    if (!chat.mounted || chat.resets != resets || (prefs.getBool(due.keys.first) ?? false)) return;
    for (final key in due.keys) {
      prefs.setBool(key, true); // ignore: discarded_futures
    }
    chat.addProactiveGreeting(text);
  }

  /// 加载插件每日卡片：先刷新插件列表，有每日卡片插件才请求，同一天只显示一次
  Future<void> _loadPluginDailyCards() async {
    final chat = ref.read(chatProvider.notifier);
    final resets = chat.resets;
    // 刷新插件列表，失败忽略
    try {
      await ref.read(pluginsProvider.notifier).load();
    } catch (_) {}

    if (!mounted) return;
    if (!ref.read(pluginsProvider).hasDailyCardPlugin) return;

    final loader = PluginDailyCardsLoader(
      fetch: ApiService().getPluginDailyCards,
      prefs: SharedPreferences.getInstance,
      today: _todayStr,
    );

    await loader.loadIfDue((cards) {
      // 等的时候换了账户、清空了测试数据：这是以前的
      if (!chat.mounted || chat.resets != resets) return false;
      // 切到别的页时，要等切换动画放完才真正关掉；这段时间取回来的用户也看不到
      if (!mounted || ModalRoute.of(context)?.isActive == false) return false;
      chat.addPluginDailyCards(cards);
      WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
      return true;
    });
  }

  void _scrollToBottom({bool animate = true}) {
    if (!_scrollController.hasClients || !_scrollController.position.hasContentDimensions) return;
    // reverse=true: position 0.0 is the bottom (newest message).
    if (animate) {
      _scrollController.animateTo(
        0,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOut,
      );
    } else {
      _scrollController.jumpTo(0);
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<int>(appReturnsProvider, (_, __) => _onReturn());
    final chatState = ref.watch(chatProvider);
    final voiceEnabled = ref.watch(voiceReplyProvider);
    final user = ref.watch(authProvider).user;
    final c = context.colors;

    return ChatSpeaker(
      warmUp: true,
      child: Scaffold(
        drawer: const PluginDrawer(),
        appBar: AppBar(
          leading: Builder(
            builder: (ctx) => IconButton(
              icon: const Icon(Icons.extension_outlined),
              onPressed: () => Scaffold.of(ctx).openDrawer(),
              tooltip: context.l10n.pluginsTitle,
            ),
          ),
          title: Row(
            children: [
              const AiAvatar(size: 36),
              const SizedBox(width: 10),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(assistantTitle(user, context.l10n), style: AppText.heading.copyWith(color: c.textPrimary)),
                  Row(
                    children: [
                      Container(width: 6, height: 6, decoration: BoxDecoration(color: c.success, shape: BoxShape.circle)),
                      const SizedBox(width: 4),
                      Text(
                        chatState.headerStatusLabel(context.l10n.chatTitleStreaming, context.l10n.chatTitleIdle),
                        style: AppText.micro.copyWith(color: c.textWeak),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
          actions: [
            IconButton(
              icon: Icon(voiceEnabled ? Icons.volume_up_rounded : Icons.volume_off_rounded,
                  color: voiceEnabled ? c.primary : c.textWeak),
              onPressed: () => ref.read(voiceReplyProvider.notifier).toggle(),
              tooltip: voiceEnabled ? context.l10n.chatTtsOff : context.l10n.chatTtsOn,
            ),
          ],
        ),
        body: Column(
          children: [
            if (outOfCreditsOf(ref))
              InsufficientCreditsBanner(
                onTap: () => openBilling(context, from: 'banner'),
              ),
            Expanded(
              child: CopyHintHost(child: ChatMessageList(controller: _scrollController)),
            ),
            ChatComposer(
              keepsDraft: true,
              onSend: () => WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom()),
            ),
          ],
        ),
      ),
    );
  }

  String _todayStr() {
    final now = DateTime.now();
    return '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  }
}
