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
  bool _listed = false; // 插件列表有过结果；一次都还没取回来时才等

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

  /// 回的第一句带上是在回答哪个插件；之后说的和聊天页一样
  ChatContext? _takeContext(PluginReminder? reminder) {
    if (_answered || reminder == null) return null;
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
      final messages = chat.messages;
      final answering = messages.length > 1 && messages.last.isUser && messages[messages.length - 2].isAsked;
      if (answering) setState(() => _answered = false);
    });

    final state = ref.watch(pluginsProvider);
    _listed = _listed || !state.loading || state.plugins.isNotEmpty;
    final plugin = state.installed.where((p) => p.id == widget.pluginId && p.reminder != null).firstOrNull;
    final question = _answered ? null : plugin?.reminder!.text;

    return Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: () => context.canPop() ? context.pop() : context.go('/chat')),
        title: Text(plugin?.name ?? l.pluginAskTitle),
      ),
      body: !_listed
          ? const Center(child: CircularProgressIndicator())
          : plugin == null && state.error != null
              ? _LoadFailed(message: state.error!, onRetry: ref.read(pluginsProvider.notifier).load)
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
                      if (showsCreditsBannerOf(ref)) InsufficientCreditsBanner(onTap: () => context.push('/billing')),
                      Expanded(child: ChatMessageList(controller: _scrollController, question: question)),
                      SafeArea(
                        top: false,
                        child: ChatComposer(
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
