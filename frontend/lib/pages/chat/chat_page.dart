import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../l10n/l10n_ext.dart';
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

  @override
  void initState() {
    super.initState();
    chatTabSelectedNotifier.addListener(_onChatTabSelected);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _onPageOpen();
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

    // 触发日历同步
    ref.read(calendarProvider.notifier).syncTodayIfNeeded();

    // 三段式时间感知问候
    await _checkAndSendGreeting();

    // 每日插件卡片（问候之后，失败不影响聊天）
    await _loadPluginDailyCards();
  }

  Future<void> _checkAndSendGreeting() async {
    final l = context.l10n;
    final prefs = await SharedPreferences.getInstance();
    final today = _todayStr();
    final user = ref.read(authProvider).user;
    if (user == null) return;

    final now = TimeOfDay.now();
    final morningParts = user.morningGreetingTime.split(':');
    final nightParts = user.nightSummaryTime.split(':');
    final morningH = int.parse(morningParts[0]);
    final morningM = int.parse(morningParts[1].split(':')[0]);
    final nightH = int.parse(nightParts[0]);

    final nowMinutes = now.hour * 60 + now.minute;
    final morningMinutes = morningH * 60 + morningM;
    final nightMinutes = nightH * 60;

    final dayGreetingKey = 'day_greeting_$today';
    final nightGreetingKey = 'night_greeting_$today';
    final dayGreetingDone = prefs.getBool(dayGreetingKey) ?? false;
    final nightGreetingDone = prefs.getBool(nightGreetingKey) ?? false;

    if (nowMinutes < morningMinutes) {
      // 阈值之前，不触发问候
      return;
    }

    if (nowMinutes >= nightMinutes && !nightGreetingDone) {
      // 晚间总结问候
      await prefs.setBool(nightGreetingKey, true);
      ref.read(chatProvider.notifier).addProactiveGreeting(eveningGreeting(l));
    } else if (!dayGreetingDone && nowMinutes >= morningMinutes) {
      // 日间首次问候
      await prefs.setBool(dayGreetingKey, true);
      final tasks = await ApiService().getTodayTasks();
      if (tasks.isEmpty) {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningEmptyGreeting(l));
      } else {
        ref.read(chatProvider.notifier).addProactiveGreeting(morningGreeting(l, tasks));
      }
    } else if (dayGreetingDone && !nightGreetingDone && nowMinutes >= morningMinutes) {
      // 日间进展问候，每 2 小时最多触发一次
      final progressKey = 'progress_greeting_${today}_${now.hour ~/ 2}';
      final progressDone = prefs.getBool(progressKey) ?? false;
      if (!progressDone) {
        await prefs.setBool(progressKey, true);
        ref.read(chatProvider.notifier).addProactiveGreeting(progressGreeting(l));
      }
    }
  }

  /// 加载插件每日卡片：先刷新插件列表，有每日卡片插件才请求，同一天只显示一次
  Future<void> _loadPluginDailyCards() async {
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
      // 切到别的页时，要等切换动画放完才真正关掉；这段时间取回来的用户也看不到
      if (!mounted || ModalRoute.of(context)?.isActive == false) return false;
      ref.read(chatProvider.notifier).addPluginDailyCards(cards);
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
            if (showsCreditsBannerOf(ref))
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
