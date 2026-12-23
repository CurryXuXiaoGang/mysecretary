import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
import '../../models/recipe_draft.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_service.dart';
import '../../services/api_error.dart';
import '../../services/link_opener.dart';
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
  // 内联断开确认状态
  bool _showingDisconnectConfirm = false;
  // 内联删除确认状态
  bool _showingDeleteConfirm = false;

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

  void _requestDisconnect() {
    setState(() => _showingDisconnectConfirm = true);
  }

  void _cancelDisconnect() {
    setState(() => _showingDisconnectConfirm = false);
  }

  Future<void> _confirmDisconnect() async {
    setState(() {
      _showingDisconnectConfirm = false;
      _actionLoading = true;
    });
    try {
      await ApiService().disconnectPlugin(widget.pluginId);
      await ref.read(pluginsProvider.notifier).load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  void _requestDelete() {
    setState(() => _showingDeleteConfirm = true);
  }

  void _cancelDelete() {
    setState(() => _showingDeleteConfirm = false);
  }

  Future<void> _confirmDelete() async {
    setState(() {
      _showingDeleteConfirm = false;
      _actionLoading = true;
    });
    try {
      await ApiService().deleteRecipe(widget.pluginId);
      await ref.read(pluginsProvider.notifier).load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      if (mounted) setState(() => _actionLoading = false);
      return;
    }
    if (mounted) context.go('/plugins');
  }

  /// 未安装先安装，然后发起授权，再用系统浏览器打开授权页
  Future<void> _connect() async {
    setState(() => _actionLoading = true);
    try {
      // 未安装时先安装
      final currentlyInstalled =
          ref.read(pluginsProvider).plugins.any((p) => p.id == widget.pluginId && p.installed);
      if (!currentlyInstalled) {
        await ref.read(pluginsProvider.notifier).install(widget.pluginId);
      }
      // 发起授权，拿到飞书授权地址
      final authorizeUrl = await ApiService().startPluginConnection(widget.pluginId);
      // 用系统浏览器打开（不用 openLinkOrToast，需要感知返回值）
      final opened = await ref.read(linkOpenerProvider).open(authorizeUrl);
      if (!opened && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.l10n.linkOpenFailed)),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(errorMessageOf(e))),
      );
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

    // 实时读取 pluginsProvider 中的安装/连接状态，操作后自动反映
    final pluginsState = ref.watch(pluginsProvider);
    final builderAsync = ref.watch(pluginBuilderInfoProvider);
    final canCreate = builderAsync.valueOrNull?.canCreate ?? false;
    PluginSummary? livePlugin;
    for (final p in pluginsState.plugins) {
      if (p.id == widget.pluginId) { livePlugin = p; break; }
    }
    final installed = livePlugin?.installed ?? false;
    final needsAccount = livePlugin?.needsAccount ?? (detail.summary.needsAccount);
    final connection = livePlugin?.connection ?? PluginConnection.none;
    final serviceName = livePlugin?.serviceName ?? (detail.summary.serviceName ?? '');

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
                      if (detail.summary.isPlan) ...[
                        const SizedBox(height: 4),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                          child: Text(l.pluginKindPlan, style: AppText.micro.copyWith(color: c.textWeak)),
                        ),
                      ],
                      if (detail.summary.mine) ...[
                        const SizedBox(height: 4),
                        Container(
                          padding:
                              const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration:
                              BoxDecoration(color: c.subtle, borderRadius: AppRadius.full),
                          child: Text(l.pluginTagMine,
                              style: AppText.micro.copyWith(color: c.textWeak)),
                        ),
                      ],
                      if (needsAccount) ...[
                        const SizedBox(height: 4),
                        if (connection == PluginConnection.connected)
                          Text(
                            l.pluginConnected(serviceName),
                            style: AppText.caption.copyWith(color: c.success),
                          )
                        else if (connection == PluginConnection.needsReauth)
                          Text(
                            l.pluginStatusNeedsReauth,
                            style: AppText.caption.copyWith(color: c.danger),
                          )
                        else
                          Text(
                            l.pluginStatusNotConnected,
                            style: AppText.caption.copyWith(color: c.textWeak),
                          ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            // 操作按钮区域
            if (_showingUninstallConfirm)
              _UninstallConfirmBlock(
                isPlan: detail.summary.isPlan,
                onCancel: _cancelUninstall,
                onConfirm: _actionLoading ? null : _confirmUninstall,
              )
            else if (_showingDisconnectConfirm)
              _DisconnectConfirmBlock(
                serviceName: serviceName,
                onCancel: _cancelDisconnect,
                onConfirm: _actionLoading ? null : _confirmDisconnect,
              )
            else if (needsAccount && connection != PluginConnection.connected)
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (connection == PluginConnection.needsReauth)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        l.pluginNeedsReauthWarning(serviceName),
                        style: AppText.caption.copyWith(color: c.warning),
                      ),
                    ),
                  FilledButton(
                    onPressed: _actionLoading ? null : _connect,
                    child: Text(l.pluginConnect(serviceName)),
                  ),
                ],
              )
            else if (needsAccount && connection == PluginConnection.connected)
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
                      onPressed: _actionLoading ? null : _requestDisconnect,
                      child: Text(l.pluginDisconnect),
                    ),
                  ),
                ],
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
            if (detail.summary.mine) ...[
              const SizedBox(height: 8),
              if (_showingDeleteConfirm)
                _DeleteConfirmBlock(
                  onCancel: _cancelDelete,
                  onConfirm: _actionLoading ? null : _confirmDelete,
                )
              else
                Row(
                  children: [
                    if (canCreate) ...[
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _actionLoading
                              ? null
                              : () => context.push('/plugins/${widget.pluginId}/edit'),
                          child: Text(l.pluginEdit),
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Expanded(
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(foregroundColor: c.danger),
                        onPressed: _actionLoading ? null : _requestDelete,
                        child: Text(l.pluginDelete),
                      ),
                    ),
                  ],
                ),
            ],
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
  const _UninstallConfirmBlock({required this.isPlan, required this.onCancel, required this.onConfirm});

  /// 方案插件不保存数据，排好的任务是用户自己的，卸载不删
  final bool isPlan;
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
          isPlan ? l.pluginUninstallConfirmPlan : l.pluginUninstallConfirm,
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

/// 内联断开确认块——避免 showDialog 时 find.text 歧义
class _DisconnectConfirmBlock extends StatelessWidget {
  const _DisconnectConfirmBlock({
    required this.serviceName,
    required this.onCancel,
    required this.onConfirm,
  });

  final String serviceName;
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
          l.pluginDisconnectConfirm(serviceName),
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
                child: Text(l.pluginDisconnect),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// 内联删除确认块：避免 showDialog 时 find.text 歧义
class _DeleteConfirmBlock extends StatelessWidget {
  const _DeleteConfirmBlock({required this.onCancel, required this.onConfirm});

  final VoidCallback onCancel;
  final VoidCallback? onConfirm;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(l.pluginDeleteConfirm,
            style: AppText.body.copyWith(color: c.textSecondary)),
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
                style: FilledButton.styleFrom(backgroundColor: c.danger),
                onPressed: onConfirm,
                child: Text(l.pluginDelete),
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
