import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_service.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';
import 'widgets/plugin_icon_view.dart';

/// 插件详情页 /plugins/:id：说明、安装/卸载操作
class PluginDetailPage extends ConsumerStatefulWidget {
  const PluginDetailPage({super.key, required this.pluginId});

  final String pluginId;

  @override
  ConsumerState<PluginDetailPage> createState() => _PluginDetailPageState();
}

class _PluginDetailPageState extends ConsumerState<PluginDetailPage> {
  PluginDetail? _detail;
  String? _loadError;
  bool _actionLoading = false;
  // 内联卸载确认状态——避免 Dialog 叠加导致 find.text('卸载') 命中两个 widget
  bool _showingUninstallConfirm = false;

  @override
  void initState() {
    super.initState();
    _loadDetail();
  }

  Future<void> _loadDetail() async {
    try {
      final detail = await ApiService().getPlugin(widget.pluginId);
      if (mounted) setState(() => _detail = detail);
    } catch (e) {
      if (mounted) setState(() => _loadError = errorMessageOf(e));
    }
  }

  Future<void> _install() async {
    setState(() => _actionLoading = true);
    try {
      await ref.read(pluginsProvider.notifier).install(widget.pluginId);
    } catch (e) {
      if (!mounted) return;
      setState(() => _actionLoading = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      return;
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  void _requestUninstall() {
    setState(() => _showingUninstallConfirm = true);
  }

  void _cancelUninstall() {
    setState(() => _showingUninstallConfirm = false);
  }

  Future<void> _confirmUninstall() async {
    setState(() {
      _showingUninstallConfirm = false;
      _actionLoading = true;
    });
    try {
      await ref.read(pluginsProvider.notifier).uninstall(widget.pluginId);
    } catch (e) {
      if (!mounted) return;
      setState(() => _actionLoading = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      return;
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;

    if (_loadError != null) {
      return Scaffold(
        appBar: AppBar(),
        body: Center(child: Text(_loadError!, style: AppText.body.copyWith(color: c.textSecondary))),
      );
    }

    final detail = _detail;
    if (detail == null) {
      return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    }

    // 实时读取 pluginsProvider 中的安装状态，安装/卸载后自动反映
    final pluginsState = ref.watch(pluginsProvider);
    final installed = pluginsState.plugins.any((p) => p.id == widget.pluginId && p.installed);

    return Scaffold(
      appBar: AppBar(title: Text(detail.summary.name)),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // 插件头部：图标 + 名字 + 简介
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                PluginIconView(icon: detail.summary.icon, size: 48),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(detail.summary.name, style: AppText.heading.copyWith(color: c.textPrimary)),
                      const SizedBox(height: 2),
                      Text(detail.summary.intro, style: AppText.caption.copyWith(color: c.textSecondary)),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            // 操作按钮区域
            if (_showingUninstallConfirm)
              _UninstallConfirmBlock(
                onCancel: _cancelUninstall,
                onConfirm: _actionLoading ? null : _confirmUninstall,
              )
            else if (installed)
              Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _actionLoading ? null : () => context.push('/plugin/${widget.pluginId}'),
                      child: Text(l.pluginOpen),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _actionLoading ? null : _requestUninstall,
                      child: Text(l.pluginUninstall),
                    ),
                  ),
                ],
              )
            else
              FilledButton(
                onPressed: _actionLoading ? null : _install,
                child: Text(l.pluginInstall),
              ),
            const SizedBox(height: 24),
            // 说明
            Text(detail.description, style: AppText.body.copyWith(color: c.textPrimary)),
            const SizedBox(height: 20),
            Text(l.pluginDataLocation, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            Text(detail.dataLocation, style: AppText.body.copyWith(color: c.textPrimary)),
            const SizedBox(height: 20),
            Text(l.pluginWillDo, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            for (final s in detail.willDo) _BulletItem(text: s),
            const SizedBox(height: 20),
            Text(l.pluginCannotDo, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
            const SizedBox(height: 8),
            for (final s in detail.cannotDo) _BulletItem(text: s),
          ],
        ),
      ),
    );
  }
}

/// 内联卸载确认块：避免 showDialog 时产生两个 "卸载" 文本导致 find.text 歧义
class _UninstallConfirmBlock extends StatelessWidget {
  const _UninstallConfirmBlock({required this.onCancel, required this.onConfirm});

  final VoidCallback onCancel;
  final VoidCallback? onConfirm;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          l.pluginUninstallConfirm,
          style: AppText.body.copyWith(color: c.textSecondary),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: onCancel,
                child: Text(l.commonCancel),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilledButton(
                onPressed: onConfirm,
                child: Text(l.pluginUninstall),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _BulletItem extends StatelessWidget {
  const _BulletItem({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 7),
            child: Container(
              width: 4,
              height: 4,
              decoration: BoxDecoration(color: c.textSecondary, shape: BoxShape.circle),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: AppText.body.copyWith(color: c.textPrimary))),
        ],
      ),
    );
  }
}
