import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/chat_context.dart';
import '../../../providers/chat_provider.dart';
import '../../../providers/voice_reply_provider.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';
import '../../../widgets/avatar_widget.dart';
import '../../billing/open_billing.dart';
import 'chat_composer.dart';
import 'chat_message_list.dart';
import 'chat_speaker.dart';
import 'insufficient_credits_banner.dart';

// 日历页、任务详情页和复盘页底部的聊天框：常驻输入条，发送后在上方展开半屏对话面板，可以收起。
// 面板里是和聊天页同一段对话，输入条就是聊天页的输入栏，所以语音、朗读、字数限制、余额不足提示都一样
class InlineChat extends ConsumerStatefulWidget {
  const InlineChat({
    super.key,
    required this.hintText,
    required this.contextBuilder,
    required this.maxPanelHeight,
    required this.entry,
    this.keepsDraft = false,
    this.voiceFactory,
  });

  // 输入框的占位文字，说明这个聊天框是针对哪一天、哪条任务、哪个月的
  final String hintText;
  // 发送那一刻调用，返回用户此刻正在看的日期、任务或月份；还不知道时返回空
  final ChatContext? Function() contextBuilder;
  // 面板展开后的高度：页面内容区高度的一半。键盘弹起时内容区变矮，面板跟着变矮
  final double maxPanelHeight;
  // 哪个页面的聊天框：calendar_inline、task_inline、review_inline
  final String entry;
  // 见 ChatComposer.keepsDraft
  final bool keepsDraft;
  // 测试用，见 ChatComposer.voiceFactory
  final VoiceInputController Function()? voiceFactory;

  @override
  ConsumerState<InlineChat> createState() => _InlineChatState();
}

class _InlineChatState extends ConsumerState<InlineChat> {
  // 面板头部加一小截对话
  static const _minPanelContent = 96.0;
  final _scrollController = ScrollController();
  bool _expanded = false;
  // 收起的动画结束之前面板内容还要留着，不然会直接消失
  bool _contentBuilt = false;

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  void _setExpanded(bool value) {
    if (_expanded == value) return;
    setState(() {
      _expanded = value;
      if (value) _contentBuilt = true;
    });
    if (value) {
      // 比如从通知直接打开详情页，聊天记录还没加载过：先加载最近的消息
      final chat = ref.read(chatProvider);
      if (chat.messages.isEmpty && chat.hasMore && !chat.isLoading) {
        ref.read(chatProvider.notifier).loadHistory(refresh: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    // 页面内容区大约是面板高度的两倍。横屏时按住说话，输入条长高后放不下，让面板让出高度。
    // 详情页、复盘页还要扣掉底部手势条
    final view = View.of(context);
    final room = widget.maxPanelHeight * 2 - view.viewPadding.bottom / view.devicePixelRatio;
    return ChatSpeaker(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: math.max(0, room)),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (outOfCreditsOf(ref)) InsufficientCreditsBanner(onTap: () => openBilling(context, from: 'banner')),
            Flexible(
              child: LayoutBuilder(builder: (context, constraints) {
                final height = math.min(widget.maxPanelHeight, constraints.maxHeight);
                // 让得太多时内容仍按最小高度排版再裁掉，不报溢出
                final contentHeight = math.max(height, _minPanelContent);
                return AnimatedContainer(
                  key: const Key('inline-chat-panel'),
                  duration: const Duration(milliseconds: 200),
                  curve: Curves.easeOut,
                  height: _expanded ? height : 0,
                  clipBehavior: Clip.hardEdge,
                  decoration: BoxDecoration(color: c.background, border: Border(top: BorderSide(color: c.border))),
                  onEnd: () {
                    if (!_expanded && _contentBuilt) setState(() => _contentBuilt = false);
                  },
                  // OverflowBox：动画途中高度很小，面板内容仍按完整高度排版再被裁掉，不会报溢出
                  child: _contentBuilt
                      ? OverflowBox(
                          alignment: Alignment.topCenter,
                          minHeight: contentHeight,
                          maxHeight: contentHeight,
                          child: Column(
                            children: [
                              _PanelHeader(onCollapse: () => _setExpanded(false)),
                              Expanded(child: ChatMessageList(controller: _scrollController)),
                            ],
                          ),
                        )
                      : null,
                );
              }),
            ),
            Semantics(
              button: true,
              label: _expanded ? l.inlineChatCollapse : l.inlineChatExpand,
              child: GestureDetector(
                key: const Key('inline-chat-handle'),
                behavior: HitTestBehavior.opaque,
                onTap: () => _setExpanded(!_expanded),
                child: Container(
                  width: double.infinity,
                  height: 20,
                  color: c.background,
                  alignment: Alignment.center,
                  child: Container(
                    width: 36,
                    height: 4,
                    decoration: BoxDecoration(color: c.borderStrong, borderRadius: AppRadius.full),
                  ),
                ),
              ),
            ),
            ChatComposer(
              hintText: widget.hintText,
              contextBuilder: widget.contextBuilder,
              entry: widget.entry,
              keepsDraft: widget.keepsDraft,
              voiceFactory: widget.voiceFactory,
              onSend: () => _setExpanded(true),
            ),
          ],
        ),
      ),
    );
  }
}

class _PanelHeader extends ConsumerWidget {
  const _PanelHeader({required this.onCollapse});

  final VoidCallback onCollapse;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final l = context.l10n;
    final state = ref.watch(chatProvider);
    final voiceEnabled = ref.watch(voiceReplyProvider);
    return Padding(
      padding: const EdgeInsets.only(left: 12, right: 4),
      child: Row(
        children: [
          const AiAvatar(size: 28),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              state.headerStatusLabel(l.chatTitleStreaming, l.chatTitleIdle),
              style: AppText.caption.copyWith(color: c.textSecondary),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          IconButton(
            key: const Key('inline-chat-voice-toggle'),
            icon: Icon(voiceEnabled ? Icons.volume_up_rounded : Icons.volume_off_rounded,
                color: voiceEnabled ? c.primary : c.textWeak),
            tooltip: voiceEnabled ? l.chatTtsOff : l.chatTtsOn,
            onPressed: () => ref.read(voiceReplyProvider.notifier).toggle(),
          ),
          IconButton(
            key: const Key('inline-chat-collapse'),
            icon: Icon(Icons.keyboard_arrow_down_rounded, color: c.textSecondary),
            tooltip: l.inlineChatCollapse,
            onPressed: onCollapse,
          ),
        ],
      ),
    );
  }
}
