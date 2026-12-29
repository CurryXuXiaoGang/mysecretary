import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/app_localizations.dart';
import '../../../l10n/date_text.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/chat_message.dart';
import '../../../theme/app_theme.dart';
import '../../../widgets/avatar_widget.dart';
import '../../../widgets/copy_actions.dart';
import 'package:go_router/go_router.dart';
import '../../../models/plugin_page.dart';
import '../../../providers/plugins_provider.dart';
import '../../plugins/widgets/plugin_chat_card_view.dart';

String formatMessageTime(DateTime dt, DateTime now, AppLocalizations l, String locale) {
  final local = dt.toLocal();
  final today = DateTime(now.year, now.month, now.day);
  final msgDay = DateTime(local.year, local.month, local.day);
  final timeStr = '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
  if (msgDay == today) return timeStr;
  if (msgDay == today.subtract(const Duration(days: 1))) return l.chatTimeYesterday(timeStr);
  if (local.year == now.year) return '${monthDayText(local, locale)} $timeStr';
  return '${yearMonthDayText(local, locale)} $timeStr';
}

class MessageBubble extends ConsumerWidget {
  final ChatMessage message;
  final bool isStreaming;

  const MessageBubble({
    super.key,
    required this.message,
    this.isStreaming = false,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isUser = message.isUser;
    final c = context.colors;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: Row(
        mainAxisAlignment: isUser ? MainAxisAlignment.end : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!isUser) ...[
            const AiAvatar(size: 32),
            const SizedBox(width: 8),
          ],
          Flexible(
            child: _copyable(Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: isUser ? c.primary : c.card,
                border: isUser ? null : Border.all(color: c.border),
                borderRadius: BorderRadius.only(
                  topLeft: const Radius.circular(AppRadius.lgValue),
                  topRight: const Radius.circular(AppRadius.lgValue),
                  bottomLeft: Radius.circular(isUser ? AppRadius.lgValue : AppRadius.smValue),
                  bottomRight: Radius.circular(isUser ? AppRadius.smValue : AppRadius.lgValue),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (message.isProactiveGreeting) ...[
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.wb_sunny_outlined, size: 14, color: isUser ? c.onPrimaryWeak : c.warning),
                        const SizedBox(width: 4),
                        Text(
                          context.l10n.chatProactiveLabel,
                          style: AppText.micro.copyWith(color: isUser ? c.onPrimaryWeak : c.warning),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                  ],
                  // 每日卡片消息且内容为空时不渲染文字区域
                  if (!message.isPluginDailyCard || message.content.isNotEmpty)
                    _buildContent(context, isUser),
                  if (message.pluginCards != null && message.pluginCards!.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    for (final record in message.pluginCards!)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: _buildPluginCard(context, ref, record),
                      ),
                  ],
                  const SizedBox(height: 4),
                  Text(
                    formatMessageTime(
                      message.createdAt,
                      DateTime.now(),
                      context.l10n,
                      Localizations.localeOf(context).languageCode,
                    ),
                    style: AppText.micro.copyWith(
                      color: isUser ? c.onPrimaryWeak : c.textWeak,
                    ),
                  ),
                ],
              ),
            )),
          ),
          if (isUser) ...[
            const SizedBox(width: 8),
            const UserAvatar(size: 32),
          ],
        ],
      ),
    );
  }

  // 复制的是消息原文，不是带光标的展示串；还在流式输出的那条不提供复制
  Widget _copyable(Widget bubble) =>
      CopyOnLongPress(text: message.content, what: 'message', enabled: !isStreaming, child: bubble);

  Widget _buildContent(BuildContext context, bool isUser) {
    final c = context.colors;
    final content = message.content + (isStreaming ? '▌' : '');
    if (isUser) {
      return Text(
        content,
        style: AppText.body.copyWith(color: c.onPrimary),
      );
    }

    final lines = content.split('\n');
    final widgets = <Widget>[];
    for (int i = 0; i < lines.length; i++) {
      final line = lines[i];
      if (line.trimLeft().startsWith('·')) {
        widgets.add(_buildTaskLine(context, line));
        // 条目之间间距小一点
        if (i < lines.length - 1 && lines[i + 1].trimLeft().startsWith('·')) {
          widgets.add(const SizedBox(height: 2));
        } else {
          widgets.add(const SizedBox(height: 6));
        }
      } else if (line.trim().isEmpty) {
        if (widgets.isNotEmpty) widgets.add(const SizedBox(height: 4));
      } else {
        widgets.add(Text(
          line,
          style: AppText.body.copyWith(color: c.textPrimary),
        ));
      }
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: widgets,
    );
  }

  Widget _buildTaskLine(BuildContext context, String line) {
    final c = context.colors;
    // 格式: · 任务名 · 时间  或  · 任务名
    final clean = line.trimLeft().substring(1).trim(); // 去掉开头的 ·
    final parts = clean.split('·');
    final title = parts.isNotEmpty ? parts[0].trim() : clean;
    final time = parts.length >= 2 ? parts[1].trim() : null;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: c.subtle,
        borderRadius: AppRadius.sm,
        border: Border(
          left: BorderSide(color: c.primary, width: 3),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Text(
              title,
              style: AppText.body.copyWith(color: c.textPrimary, fontWeight: FontWeight.w500),
            ),
          ),
          if (time != null) ...[
            const SizedBox(width: 8),
            Text(
              time,
              style: AppText.captionStrong.copyWith(color: c.primary),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildPluginCard(
      BuildContext context, WidgetRef ref, PluginCardRecord record) {
    // 判断是否已安装，决定"打开插件"跳转到插件页还是详情页
    final isInstalled = ref
        .watch(pluginsProvider)
        .installed
        .any((p) => p.id == record.pluginId);
    return PluginChatCardView(
      record: record,
      dailyCard: message.isPluginDailyCard,
      onOpenPlugin: () {
        if (isInstalled) {
          context.push('/plugin/${record.pluginId}');
        } else {
          context.push('/plugins/${record.pluginId}');
        }
      },
    );
  }
}
