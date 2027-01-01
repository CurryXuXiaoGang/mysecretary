import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../models/plugin_page.dart';
import '../../../services/link_opener.dart';
import '../../../theme/app_theme.dart';
import '../../../widgets/clamp_text.dart';
import '../../../widgets/copy_actions.dart';
import 'plugin_chart_view.dart';

/// 动作回调类型：按钮、卡片动作、搜索/输入提交
typedef PluginActionHandler = Future<void> Function(PluginAction action, {String? text});

/// 渲染插件页面积木列表，把动作回调统一向下传递。
/// 提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到看得见
class PluginBlocksView extends ConsumerWidget {
  const PluginBlocksView({
    super.key,
    required this.blocks,
    required this.onAction,
    this.busy = false,
  });

  final List<PluginBlock> blocks;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    Widget viewOf(PluginBlock b) => _PluginBlockView(block: b, onAction: onAction, busy: busy);
    final views = <Widget>[];
    for (var i = 0; i < blocks.length; i++) {
      if (PluginPageSpec.isQuestion(blocks, i)) {
        final buttons = blocks[i + 1];
        // 换了一份页面就是新的一问；同一份页面重画（等结果时按钮变灰）不算
        views.add(_Question(key: ObjectKey(buttons), children: [viewOf(blocks[i]), viewOf(buttons)]));
        i++;
      } else {
        views.add(viewOf(blocks[i]));
      }
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: views);
  }
}

/// 问用户的一组（比如要不要删这条记录），刚出现时滚到整组都看得见，本来就看得见时不动。
/// 点的那条在屏幕最下面时，确认正好落在屏幕外面，不滚就像点了没反应
class _Question extends StatefulWidget {
  const _Question({super.key, required this.children});

  final List<Widget> children;

  @override
  State<_Question> createState() => _QuestionState();
}

class _QuestionState extends State<_Question> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final box = context.findRenderObject()! as RenderBox;
      // 连系统导航栏占的那一截也算上：只滚到屏幕底边，按钮还压在导航栏下面
      final shown = Offset.zero & Size(box.size.width, box.size.height + MediaQuery.paddingOf(context).bottom);
      box.showOnScreen(rect: shown, duration: const Duration(milliseconds: 200));
    });
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: widget.children);
}

// ——— 路由积木 ———

class _PluginBlockView extends ConsumerWidget {
  const _PluginBlockView({required this.block, required this.onAction, required this.busy});

  final PluginBlock block;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return switch (block) {
      SectionBlock(:final title) => _SectionBlockView(title: title),
      TextBlock(:final text, :final copyable) => _TextBlockView(text: text, copyable: copyable),
      CardListBlock(:final items) =>
        _CardListBlockView(items: items, onAction: onAction, busy: busy),
      ButtonsBlock(:final buttons) =>
        _ButtonsBlockView(buttons: buttons, onAction: onAction, busy: busy),
      SearchBlock(:final placeholder, :final value, :final action) =>
        _SearchBlockView(placeholder: placeholder, value: value, action: action, onAction: onAction, busy: busy),
      InputBlock(:final placeholder, :final multiline, :final submitLabel, :final action) =>
        _InputBlockView(placeholder: placeholder, multiline: multiline, submitLabel: submitLabel, action: action, onAction: onAction, busy: busy),
      EmptyBlock(:final title, :final body) => _EmptyBlockView(title: title, body: body),
      NoticeBlock(:final warning, :final text) => _NoticeBlockView(warning: warning, text: text),
      final ChartBlock chart => Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
          child: PluginChartView(chart: chart),
        ),
      UnsupportedBlock() => const SizedBox.shrink(),
    };
  }
}

// ——— 分组标题 ———

class _SectionBlockView extends StatelessWidget {
  const _SectionBlockView({required this.title});
  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 20, 16, 6),
      child: Text(title, style: AppText.captionStrong.copyWith(color: context.colors.textSecondary)),
    );
  }
}

// ——— 文字 ———

class _TextBlockView extends StatelessWidget {
  const _TextBlockView({required this.text, required this.copyable});
  final String text;
  final bool copyable;

  @override
  Widget build(BuildContext context) {
    return CopyOnLongPress(
      text: text,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(text, style: AppText.body.copyWith(color: context.colors.textPrimary)),
            if (copyable) CopyTextLink(text: text),
          ],
        ),
      ),
    );
  }
}

// ——— 卡片列表 ———

class _CardListBlockView extends ConsumerWidget {
  const _CardListBlockView({required this.items, required this.onAction, required this.busy});

  final List<PluginCard> items;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Column(
        // 每张都撑满：内容短的卡片原来缩在中间，和上面的图对不齐
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final card in items)
            _CardItemView(card: card, onAction: onAction, busy: busy),
        ],
      ),
    );
  }
}

class _CardItemView extends ConsumerWidget {
  const _CardItemView({required this.card, required this.onAction, required this.busy});

  final PluginCard card;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    return CopyOnLongPress(
      text: card.copyContent,
      enabled: card.copyable,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        decoration: BoxDecoration(
          color: c.card,
          borderRadius: AppRadius.md,
          border: Border.all(color: c.border),
        ),
        child: InkWell(
          onTap: card.action != null && !busy ? () => onAction(card.action!) : null,
          borderRadius: AppRadius.md,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (card.title != null)
                  Text(card.title!, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                if (card.body != null) ...[
                  const SizedBox(height: 4),
                  if (card.clamp)
                    ClampText(card.body!, style: AppText.body.copyWith(color: c.textSecondary))
                  else
                    Text(card.body!, style: AppText.body.copyWith(color: c.textSecondary)),
                ],
                if (card.meta != null) ...[
                  const SizedBox(height: 4),
                  Text(card.meta!, style: AppText.caption.copyWith(color: c.textWeak)),
                ],
                if (card.tags.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      for (final tag in card.tags)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                          child: Text(tag, style: AppText.micro.copyWith(color: c.textSecondary)),
                        ),
                    ],
                  ),
                ],
                if (card.link != null) ...[
                  const SizedBox(height: 8),
                  GestureDetector(
                    onTap: () => openLinkOrToast(context, ref, card.link!.url),
                    child: Text(
                      card.link!.label ?? card.link!.url,
                      style: AppText.caption.copyWith(color: c.primary),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ——— 按钮行 ———

class _ButtonsBlockView extends StatelessWidget {
  const _ButtonsBlockView({required this.buttons, required this.onAction, required this.busy});

  final List<PluginButton> buttons;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: Row(
        children: [
          for (int i = 0; i < buttons.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Expanded(child: _buildButton(buttons[i])),
          ],
        ],
      ),
    );
  }

  Widget _buildButton(PluginButton btn) {
    if (btn.primary) {
      return FilledButton(
        onPressed: busy ? null : () => onAction(btn.action),
        child: Text(btn.label),
      );
    }
    return OutlinedButton(
      onPressed: busy ? null : () => onAction(btn.action),
      child: Text(btn.label),
    );
  }
}

// ——— 搜索框 ———

class _SearchBlockView extends StatefulWidget {
  const _SearchBlockView({
    required this.placeholder,
    required this.value,
    required this.action,
    required this.onAction,
    required this.busy,
  });

  final String placeholder;
  final String? value;
  final PluginAction action;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  State<_SearchBlockView> createState() => _SearchBlockViewState();
}

class _SearchBlockViewState extends State<_SearchBlockView> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.value);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    if (widget.busy) return;
    final text = _ctrl.text.trim();
    widget.onAction(widget.action, text: text.isEmpty ? null : text);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: TextField(
        controller: _ctrl,
        enabled: !widget.busy,
        decoration: InputDecoration(
          hintText: widget.placeholder,
          suffixIcon: IconButton(
            icon: const Icon(Icons.search),
            onPressed: widget.busy ? null : _submit,
          ),
        ),
        textInputAction: TextInputAction.search,
        onSubmitted: (_) => _submit(),
      ),
    );
  }
}

// ——— 输入框 ———

class _InputBlockView extends StatefulWidget {
  const _InputBlockView({
    required this.placeholder,
    required this.multiline,
    required this.submitLabel,
    required this.action,
    required this.onAction,
    required this.busy,
  });

  final String placeholder;
  final bool multiline;
  final String submitLabel;
  final PluginAction action;
  final PluginActionHandler onAction;
  final bool busy;

  @override
  State<_InputBlockView> createState() => _InputBlockViewState();
}

class _InputBlockViewState extends State<_InputBlockView> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  bool get _canSubmit => !widget.busy && _ctrl.text.trim().isNotEmpty;

  void _submit() {
    if (!_canSubmit) return;
    widget.onAction(widget.action, text: _ctrl.text);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: _ctrl,
            enabled: !widget.busy,
            maxLines: widget.multiline ? null : 1,
            decoration: InputDecoration(hintText: widget.placeholder),
            onChanged: (_) => setState(() {}),
            onSubmitted: widget.multiline ? null : (_) => _submit(),
          ),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: _canSubmit ? _submit : null,
            child: Text(widget.submitLabel),
          ),
        ],
      ),
    );
  }
}

// ——— 空状态 ———

class _EmptyBlockView extends StatelessWidget {
  const _EmptyBlockView({required this.title, this.body});
  final String title;
  final String? body;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      child: Column(
        children: [
          Text(title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          if (body != null) ...[
            const SizedBox(height: 8),
            Text(body!, style: AppText.body.copyWith(color: c.textSecondary), textAlign: TextAlign.center),
          ],
        ],
      ),
    );
  }
}

// ——— 提示条 ———

class _NoticeBlockView extends StatelessWidget {
  const _NoticeBlockView({required this.warning, required this.text});
  final bool warning;
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final bg = warning ? c.warningSoft : c.primarySoft;
    final fg = warning ? c.warning : c.primary;
    return CopyOnLongPress(
      text: text,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: bg, borderRadius: AppRadius.md),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              warning ? Icons.warning_amber_rounded : Icons.info_outline,
              color: fg,
              size: 16,
            ),
            const SizedBox(width: 8),
            Expanded(child: Text(text, style: AppText.caption.copyWith(color: fg))),
          ],
        ),
      ),
    );
  }
}
