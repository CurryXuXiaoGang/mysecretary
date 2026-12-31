import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin_market.dart';
import '../../../providers/plugin_market_provider.dart';
import '../../../services/api_error.dart';
import '../../../services/api_service.dart';
import '../../../theme/app_theme.dart';

/// 自己的插件详情页底部的「插件市场」区块
class MarketAuthorSection extends ConsumerStatefulWidget {
  const MarketAuthorSection({super.key, required this.pluginId});

  final String pluginId;

  @override
  ConsumerState<MarketAuthorSection> createState() => _MarketAuthorSectionState();
}

class _MarketAuthorSectionState extends ConsumerState<MarketAuthorSection> {
  bool _actionLoading = false;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final statusAsync = ref.watch(myMarketStatusProvider(widget.pluginId));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 24),
        Divider(height: 1, color: c.border),
        const SizedBox(height: 16),
        Text(l.pluginMarketSectionTitle,
            style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
        const SizedBox(height: 8),
        statusAsync.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) =>
              Text(errorMessageOf(e), style: AppText.caption.copyWith(color: c.textSecondary)),
          data: (status) => _StatusBlock(
            pluginId: widget.pluginId,
            status: status,
            actionLoading: _actionLoading,
            onLoading: (v) => setState(() => _actionLoading = v),
            onRefresh: () => ref.invalidate(myMarketStatusProvider(widget.pluginId)),
          ),
        ),
      ],
    );
  }
}

class _StatusBlock extends ConsumerWidget {
  const _StatusBlock({
    required this.pluginId,
    required this.status,
    required this.actionLoading,
    required this.onLoading,
    required this.onRefresh,
  });

  final String pluginId;
  final MyMarketStatus status;
  final bool actionLoading;
  final void Function(bool) onLoading;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;
    final l = context.l10n;

    final statusText = _statusText(status, l);
    final buttons = _buttons(context, ref, status);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(statusText, style: AppText.body.copyWith(color: c.textSecondary)),
        if (status.rejectReason != null) ...[
          const SizedBox(height: 4),
          Text(
            l.pluginMarketRejectReason(status.rejectReason!),
            style: AppText.caption.copyWith(color: c.warning),
          ),
        ],
        if (buttons.isNotEmpty) ...[
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: buttons,
          ),
        ],
      ],
    );
  }

  String _statusText(MyMarketStatus s, dynamic l) {
    if (s.pending) {
      return s.state == 'listed' ? l.pluginMarketStatusListedNewVersion : l.pluginMarketStatusInReview;
    }
    return switch (s.state) {
      'listed' => l.pluginMarketStatusListed,
      'delisted' => l.pluginMarketStatusDelisted,
      'blocked' => s.blockReason != null
          ? l.pluginMarketStatusBlocked(s.blockReason!)
          : l.pluginMarketStatusDelisted,
      _ => l.pluginMarketStatusNone,
    };
  }

  List<Widget> _buttons(BuildContext context, WidgetRef ref, MyMarketStatus s) {
    final l = context.l10n;
    final buttons = <Widget>[];

    if (s.pending) {
      // 有待审提交：撤回
      buttons.add(OutlinedButton(
        onPressed: actionLoading ? null : () => _withdraw(context, ref),
        child: Text(l.pluginMarketWithdraw),
      ));
    } else {
      switch (s.state) {
        case 'listed':
          buttons.add(OutlinedButton(
            onPressed: actionLoading ? null : () => _showSubmitDialog(context, ref, isNew: false),
            child: Text(l.pluginMarketSubmitNewVersion),
          ));
          buttons.add(OutlinedButton(
            onPressed: actionLoading ? null : () => _confirmUnlist(context, ref),
            child: Text(l.pluginMarketUnlist),
          ));
        case 'none':
        case 'delisted':
        case 'blocked':
          buttons.add(FilledButton(
            onPressed: actionLoading ? null : () => _showSubmitDialog(context, ref, isNew: true),
            child: Text(l.pluginMarketSubmit),
          ));
      }
    }

    return buttons;
  }

  Future<void> _showSubmitDialog(BuildContext context, WidgetRef ref, {required bool isNew}) async {
    if (!context.mounted) return;
    final result = await showDialog<bool>(
      context: context,
      builder: (ctx) => _SubmitDialog(
        initialAuthorName: status.authorName ?? '',
        pluginId: pluginId,
      ),
    );
    if (result == true) {
      onRefresh();
    }
  }

  Future<void> _withdraw(BuildContext context, WidgetRef ref) async {
    onLoading(true);
    try {
      await ApiService().withdrawFromMarket(pluginId);
      onRefresh();
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      }
    }
    onLoading(false);
  }

  Future<void> _confirmUnlist(BuildContext context, WidgetRef ref) async {
    final l = context.l10n;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        content: Text(l.pluginMarketUnlistConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l.commonCancel)),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(l.pluginMarketUnlist)),
        ],
      ),
    );
    if (confirm != true) return;
    if (!context.mounted) return;
    onLoading(true);
    try {
      await ApiService().unlistFromMarket(pluginId);
      onRefresh();
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      }
    }
    onLoading(false);
  }
}

class _SubmitDialog extends StatefulWidget {
  const _SubmitDialog({required this.initialAuthorName, required this.pluginId});

  final String initialAuthorName;
  final String pluginId;

  @override
  State<_SubmitDialog> createState() => _SubmitDialogState();
}

class _SubmitDialogState extends State<_SubmitDialog> {
  late final TextEditingController _ctrl;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.initialAuthorName);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = context.colors;
    return AlertDialog(
      title: Text(l.pluginMarketSectionTitle),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l.pluginMarketSubmitHint,
              style: AppText.caption.copyWith(color: c.textSecondary)),
          const SizedBox(height: 12),
          TextField(
            controller: _ctrl,
            decoration: InputDecoration(
              labelText: l.pluginMarketAuthorNameLabel,
              errorText: _error,
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _loading ? null : () => Navigator.pop(context, false),
          child: Text(l.commonCancel),
        ),
        TextButton(
          onPressed: _loading ? null : _submit,
          child: Text(l.pluginMarketSubmitButton),
        ),
      ],
    );
  }

  Future<void> _submit() async {
    setState(() { _loading = true; _error = null; });
    try {
      await ApiService().submitToMarket(widget.pluginId, authorName: _ctrl.text.trim());
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = errorMessageOf(e);
      });
    }
  }
}
