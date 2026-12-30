import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/chat_context.dart';
import '../../models/plugin.dart';
import '../../providers/chat_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../theme/app_theme.dart';
import '../billing/open_billing.dart';
import '../chat/widgets/chat_composer.dart';
import '../chat/widgets/chat_message_list.dart';
import '../chat/widgets/chat_speaker.dart';
import '../chat/widgets/insufficient_credits_banner.dart';

/// 点开插件提醒到的那一页：和聊天页同一段对话，最下面是插件在问的那句，回一句就行
class PluginAskPage extends ConsumerStatefulWidget {
  const PluginAskPage({super.key, required this.pluginId});

  final String pluginId;

  @override
  ConsumerState<PluginAskPage> createState() => _PluginAskPageState();
}

class _PluginAskPageState extends ConsumerState<PluginAskPage> {
  final _scrollController = ScrollController();
  bool _answered = false;
  bool _unsure = false; // 回的那句断在半路，不知道记没记上：先照没记上的重新问
  bool _listed = false; // 插件列表取成功过；一次都还没取回来时，转圈或者显示取失败

  @override
  void initState() {
    super.initState();
    // 直接从通知打开的，聊天记录还没取过
    Future.microtask(() {
      if (!mounted) return;
      final chat = ref.read(chatProvider);
      if (chat.messages.isEmpty && chat.hasMore) unawaited(ref.read(chatProvider.notifier).loadHistory(refresh: true));
    });
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  /// 回的第一句带上是在回答哪个插件；之后说的和聊天页一样。上一条还在回复时发不出去，就不算回答
  ChatContext? _takeContext(PluginReminder? reminder) {
    if (_answered || reminder == null || ref.read(chatProvider).isStreaming) return null;
    setState(() => _answered = true);
    return ChatContext.plugin(widget.pluginId, question: reminder.text);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    // 没得到回复：重新问一次，再回还带着。后来说的别的话出错，不再问
    ref.listen<int>(chatProvider.select((s) => s.completedReplies), (before, now) {
      final chat = ref.read(chatProvider);
      if (now == before || (chat.error == null && chat.errorCode == null)) return;
      // 最后一句用户的话，前面是问的那句：中间插进来的问候不影响
      final messages = chat.messages;
      final i = messages.lastIndexWhere((m) => m.isUser);
      final answering = i > 0 && messages[i - 1].isAsked;
      if (answering) {
        setState(() {
          _answered = false;
          _unsure = true;
        });
      }
    });
    // 切回来取到了回答：其实记好了，不再问
    ref.listen<String?>(chatProvider.select((s) => s.error), (before, now) {
      if (!_unsure || before == null || now != null) return;
      _unsure = false;
      if (ref.read(chatProvider).lastAnswered) setState(() => _answered = true);
    });

    final state = ref.watch(pluginsProvider);
    _listed = _listed || state.plugins.isNotEmpty || (!state.loading && state.error == null);
    final plugin = state.installed.where((p) => p.id == widget.pluginId && p.reminder != null).firstOrNull;
    final question = _answered ? null : plugin?.reminder!.text;

    return Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: () => context.canPop() ? context.pop() : context.go('/chat')),
        title: Text(plugin?.name ?? l.pluginAskTitle),
      ),
      body: !_listed
          ? state.error != null && !state.loading
              ? _LoadFailed(message: state.error!, onRetry: ref.read(pluginsProvider.notifier).load)
              : const Center(child: CircularProgressIndicator())
          : ChatSpeaker(
                  child: Column(
                    children: [
                      if (plugin == null)
                        Container(
                          width: double.infinity,
                          color: c.subtle,
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                          child: Text(l.pluginAskGone, style: AppText.caption.copyWith(color: c.textSecondary)),
                        ),
                      if (outOfCreditsOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
                      Expanded(child: ChatMessageList(controller: _scrollController, question: question)),
                      SafeArea(
                        top: false,
                        child: ChatComposer(
                          entry: 'plugin_ask',
                          hintText: question == null ? null : l.pluginAskHint,
                          contextBuilder: () => _takeContext(plugin?.reminder),
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }
}

class _LoadFailed extends StatelessWidget {
  const _LoadFailed({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(message,
                  style: AppText.body.copyWith(color: context.colors.textSecondary), textAlign: TextAlign.center),
              const SizedBox(height: 16),
              OutlinedButton(onPressed: onRetry, child: Text(context.l10n.commonRetry)),
            ],
          ),
        ),
      );
}
