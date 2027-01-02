import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin.dart';
import '../../providers/chat_draft_provider.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugin_market_provider.dart';
import '../../providers/plugin_page_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_service.dart';
import '../../services/api_error.dart';
import '../../services/link_opener.dart';
import '../../theme/app_theme.dart';
import 'widgets/app_connect.dart';
import 'widgets/confirm_notes.dart';
import 'widgets/key_connect.dart';
import 'widgets/market_author_section.dart';
import 'widgets/phone_reminder.dart';
import 'widgets/plugin_detail_parts.dart';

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
      final detail = await ref.read(pluginsProvider.notifier).fetchDetail(widget.pluginId);
      if (mounted) setState(() => _detail = detail);
    } catch (e) {
      if (mounted) setState(() => _loadError = errorMessageOf(e));
    }
  }

  /// 还留在这一页后面的插件页，没有就是 null
  PluginPageNotifier? get _pageBehind {
    final page = pluginPageProvider(widget.pluginId);
    return ref.exists(page) ? ref.read(page.notifier) : null;
  }

  void _open() {
    // 在网页上重新连接的，这边的状态一直是已连接，后面的插件页不知道要更新
    _pageBehind?.refreshConnectPrompt();
    context.push('/plugin/${widget.pluginId}');
  }

  /// 开始练：那句话写进聊天的输入框，由用户自己点发送。发之前常要加一句（"我只有周二周四有空"），发一句也要扣点
  void _startPractice(String say) {
    ref.read(chatDraftProvider.notifier).update((draft) => draft.withLine(say));
    context.go('/chat');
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
    if (!mounted) return;
    setState(() => _actionLoading = false);
    // 用不了又不是自己建的：卸掉以后什么都不剩，回上一页
    final summary = _detail?.summary;
    if (summary != null && summary.unavailable && !summary.mine) {
      context.canPop() ? context.pop('deleted') : context.go('/plugins');
    }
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
    // 先取好：还没断开完就返回插件页的，那一页和列表也要更新
    final page = _pageBehind;
    final plugins = ref.read(pluginsProvider.notifier);
    try {
      await ApiService().disconnectPlugin(widget.pluginId);
      if (page != null && page.mounted) page.load();
      await plugins.load();
      // 断开以后怎么连可能变了（老连接断开后改成自己建应用），照服务端现在给的显示
      await _refetchDetail();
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
      await ref.read(pluginsProvider.notifier).delete(widget.pluginId);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      if (mounted) setState(() => _actionLoading = false);
      return;
    }
    if (!mounted) return;
    if (context.canPop()) {
      context.pop('deleted');
    } else {
      context.go('/plugins');
    }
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
      await _refetchDetail(); // 这个账户可能已经改成自己建应用
    }
    if (mounted) setState(() => _actionLoading = false);
  }

  /// 悄悄重取详情，取不到就照旧显示。返回取到没有
  Future<bool> _refetchDetail() async {
    if (!mounted) return false;
    try {
      final detail = await ref.read(pluginsProvider.notifier).fetchDetail(widget.pluginId);
      if (mounted) setState(() => _detail = detail);
      return true;
    } catch (_) {
      return false;
    }
  }

  /// 开始在自己的飞书里建应用，未安装先安装
  Future<PluginAppFlow> _startAppConnection(int accountEpoch) async {
    final plugins = ref.read(pluginsProvider.notifier);
    if (!ref.read(pluginsProvider).plugins.any((p) => p.id == widget.pluginId && p.installed)) {
      await plugins.install(widget.pluginId);
    }
    return ApiService().startAppConnection(widget.pluginId, accountEpoch: accountEpoch);
  }

  /// 连接有结果了：详情、列表、后面那一页都更新
  Future<bool> _appConnectSettled() async {
    // 先取好：还没取完就返回插件页的，那一页和列表也要更新
    final page = _pageBehind;
    final plugins = ref.read(pluginsProvider.notifier);
    if (page != null && page.mounted) page.refreshConnectPrompt();
    await plugins.load();
    return _refetchDetail();
  }

  /// 提交密钥，未安装先安装。返回要显示在区块里的出错说明，连上了返回 null
  Future<String?> _connectWithKey(String key) async {
    setState(() => _actionLoading = true);
    // 先取好：还没连完就返回插件页的，那一页和列表也要更新
    final page = _pageBehind;
    final plugins = ref.read(pluginsProvider.notifier);
    final installed = ref.read(pluginsProvider).plugins.any((p) => p.id == widget.pluginId && p.installed);
    final epoch = ApiService().accountEpoch; // 密钥只发给点提交时的账户
    String? error;
    try {
      if (!installed) await plugins.install(widget.pluginId);
      await ApiService().connectPluginKey(widget.pluginId, key, accountEpoch: epoch);
      // 只在那一页停在"去连接"时重取，上面写着的字不动
      if (page != null && page.mounted) page.refreshConnectPrompt();
      await plugins.load();
      // 列表没取到时 load 不抛错，页面会还显示未连接
      if (mounted && ref.read(pluginsProvider).error != null) await _refetchAfterKeySaved(plugins);
    } catch (e) {
      error = errorMessageOf(e);
    }
    if (mounted) setState(() => _actionLoading = false);
    return error;
  }

  /// 密钥已经存好：单独重取这个插件的状态，还取不到就说一声
  Future<void> _refetchAfterKeySaved(PluginsNotifier plugins) async {
    try {
      await plugins.fetchDetail(widget.pluginId);
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(context.l10n.pluginKeyRefreshFailed)));
    }
  }

  /// 市场插件已装时反映问题
  Future<void> _reportProblem() async {
    final l = context.l10n;
    final ctrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l.pluginMarketReport),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(l.pluginMarketReportHint,
                style: AppText.caption.copyWith(color: ctx.colors.textSecondary)),
            const SizedBox(height: 8),
            TextField(
              controller: ctrl,
              maxLength: 200,
              maxLines: 3,
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l.commonCancel)),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(l.pluginMarketSubmitButton),
          ),
        ],
      ),
    );
    if (submitted != true || !mounted) return;
    try {
      await ApiService().reportMarketPlugin(widget.pluginId, text: ctrl.text.trim());
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l.pluginMarketReported)));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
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
    final hasMarket = builderAsync.valueOrNull?.market ?? false;
    PluginSummary? livePlugin;
    for (final p in pluginsState.plugins) {
      if (p.id == widget.pluginId) { livePlugin = p; break; }
    }
    final installed = livePlugin?.installed ?? false;
    final off = detail.summary.unavailable; // 移出名单了：只剩断开、卸载、删除
    final needsAccount = livePlugin?.needsAccount ?? (detail.summary.needsAccount);
    final connection = livePlugin?.connection ?? PluginConnection.none;
    final serviceName = livePlugin?.serviceName ?? (detail.summary.serviceName ?? '');
    final planStart = detail.planStart;
    // 填密钥连接的插件，还没连上时用下面的区块，不跳授权页
    final keyGuide = needsAccount && connection != PluginConnection.connected ? detail.keyGuide : null;
    final marketDetail = detail.market;
    final appConnect = detail.appConnect;

    // 自建插件 + 市场功能开启时，取这个插件在市场上的状态（用于删除确认的附加提示）
    final myMarketStatusAsync = (hasMarket && detail.summary.mine && !off)
        ? ref.watch(myMarketStatusProvider(detail.summary.id))
        : null;
    final marketListed = myMarketStatusAsync?.valueOrNull?.state == 'listed';

    // 市场插件额外信息（插在头部标签之后）
    final List<Widget> marketExtra = [
      if (marketDetail != null) ...[
        const SizedBox(height: 4),
        Text(
          l.pluginMarketAuthor(marketDetail.authorName),
          style: AppText.caption.copyWith(color: c.textWeak),
        ),
        if (marketDetail.state == 'delisted') ...[
          const SizedBox(height: 4),
          Text(l.pluginMarketDelisted,
              style: AppText.caption.copyWith(color: c.textSecondary)),
        ] else if (marketDetail.state == 'blocked') ...[
          const SizedBox(height: 4),
          Text(
            marketDetail.reason != null
                ? l.pluginMarketBlocked(marketDetail.reason!)
                : l.pluginMarketBlockedNoReason,
            style: AppText.caption.copyWith(color: c.danger),
          ),
        ],
      ],
    ];

    // 连接状态行（插入详情头部的 extra 区域）
    final List<Widget> connectionStatus = needsAccount
        ? [
            const SizedBox(height: 4),
            if (connection == PluginConnection.connected)
              Text(l.pluginConnected(serviceName),
                  style: AppText.caption.copyWith(color: c.success))
            else if (connection == PluginConnection.needsReauth)
              Text(l.pluginStatusNeedsReauth,
                  style: AppText.caption.copyWith(color: c.danger))
            else
              Text(l.pluginStatusNotConnected,
                  style: AppText.caption.copyWith(color: c.textWeak)),
          ]
        : [];

    // 市场插件且非 listed 状态且未装时，不出现「安装」按钮
    final canShowInstall = marketDetail == null ||
        installed ||
        marketDetail.state == 'listed';

    return Scaffold(
      appBar: AppBar(title: Text(detail.summary.name)),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // 插件头部（含市场作者信息 + 连接状态）
            PluginDetailHeader(detail: detail, extra: [...marketExtra, ...connectionStatus]),
            const SizedBox(height: 16),
            // 操作按钮区域
            if (_showingUninstallConfirm)
              _UninstallConfirmBlock(
                plugin: detail.summary,
                note: appConnect?.uninstallNote,
                onCancel: _cancelUninstall,
                onConfirm: _actionLoading ? null : _confirmUninstall,
              )
            else if (_showingDisconnectConfirm)
              _DisconnectConfirmBlock(
                message: appConnect?.disconnectNote ?? l.pluginDisconnectConfirm(serviceName),
                onCancel: _cancelDisconnect,
                onConfirm: _actionLoading ? null : _confirmDisconnect,
              )
            else if (off)
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (needsAccount && connection == PluginConnection.connected)
                    OutlinedButton(
                      onPressed: _actionLoading ? null : _requestDisconnect,
                      child: Text(l.pluginDisconnect),
                    ),
                  if (installed)
                    OutlinedButton(
                      onPressed: _actionLoading ? null : _requestUninstall,
                      child: Text(l.pluginUninstall),
                    ),
                ],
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
                  if (appConnect != null)
                    AppConnect(
                      key: const ValueKey('app-connect'),
                      pluginId: widget.pluginId,
                      connect: appConnect,
                      busy: _actionLoading,
                      onStart: _startAppConnection,
                      onSettled: _appConnectSettled,
                    )
                  else if (keyGuide == null)
                    FilledButton(
                      onPressed: _actionLoading ? null : _connect,
                      child: Text(l.pluginConnect(serviceName)),
                    ),
                ],
              )
            else if (needsAccount && installed)
              Row(
                children: [
                  Expanded(
                    child: FilledButton(
                      onPressed: _actionLoading ? null : _open,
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
            else if (installed) ...[
              if (planStart != null) ...[
                FilledButton(
                  onPressed: _actionLoading ? null : () => _startPractice(planStart),
                  child: Text(l.pluginStartPractice),
                ),
                const SizedBox(height: 8),
              ],
              Row(
                children: [
                  Expanded(
                    // 一页只留一个主按钮
                    child: planStart != null
                        ? OutlinedButton(onPressed: _actionLoading ? null : _open, child: Text(l.pluginOpen))
                        : FilledButton(onPressed: _actionLoading ? null : _open, child: Text(l.pluginOpen)),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _actionLoading ? null : _requestUninstall,
                      child: Text(l.pluginUninstall),
                    ),
                  ),
                ],
              ),
              // 市场插件已装：反映问题
              if (marketDetail != null) ...[
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: _actionLoading ? null : _reportProblem,
                  child: Text(l.pluginMarketReport),
                ),
              ],
            ] else if (canShowInstall)
              // 需要账号、连接还在但没装的也走这里（测试账户清空数据之后），不用重新授权
              FilledButton(
                onPressed: _actionLoading ? null : _install,
                child: Text(l.pluginInstall),
              ),
            // 自建插件的管理操作（市场插件 mine=false 不走这里）
            if (detail.summary.mine) ...[
              const SizedBox(height: 8),
              if (_showingDeleteConfirm)
                _DeleteConfirmBlock(
                  plugin: detail.summary,
                  marketListed: marketListed,
                  onCancel: _cancelDelete,
                  onConfirm: _actionLoading ? null : _confirmDelete,
                )
              else
                Row(
                  children: [
                    if (canCreate && !off && !widget.pluginId.startsWith('r-')) ...[
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _actionLoading
                              ? null
                              : () async {
                                  final saved = await context.push<bool>(
                                      '/plugins/${widget.pluginId}/edit');
                                  if (saved == true && mounted) _loadDetail();
                                },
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
            if (livePlugin != null && installed && livePlugin.reminder != null) ...[
              const SizedBox(height: 12),
              PhoneReminder(plugin: livePlugin),
            ],
            const SizedBox(height: 24),
            // 说明 + 数据存在哪 + 它会 + 它碰不到
            if (!off) PluginDetailSections(detail: detail) else Text(detail.description, style: AppText.body),
            if (keyGuide != null && !_showingUninstallConfirm && !_showingDisconnectConfirm)
              KeyConnect(
                key: const ValueKey('key-connect'), // 安装后上面多出别的行，输入和报错不能丢
                guide: keyGuide,
                serviceName: serviceName,
                busy: _actionLoading,
                onSubmit: _connectWithKey,
              ),
            // 自建插件 + 市场功能：「插件市场」管理区块
            if (detail.summary.mine && hasMarket && !off)
              MarketAuthorSection(pluginId: detail.summary.id),
          ],
        ),
      ),
    );
  }
}

/// 内联卸载确认块：避免 showDialog 时产生两个 "卸载" 文本导致 find.text 歧义
class _UninstallConfirmBlock extends StatelessWidget {
  const _UninstallConfirmBlock({required this.plugin, required this.onCancel, required this.onConfirm, this.note});

  final PluginSummary plugin;
  /// 连接方式带来的另一句
  final String? note;
  final VoidCallback onCancel;
  final VoidCallback? onConfirm;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ConfirmNotes.uninstall(plugin),
        if (note != null) ...[
          const SizedBox(height: 8),
          Text(note!, style: AppText.body.copyWith(color: context.colors.textSecondary)),
        ],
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
    required this.message,
    required this.onCancel,
    required this.onConfirm,
  });

  final String message;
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
          message,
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
  const _DeleteConfirmBlock({
    required this.plugin,
    required this.onCancel,
    required this.onConfirm,
    this.marketListed = false,
  });

  final PluginSummary plugin;
  final VoidCallback onCancel;
  final VoidCallback? onConfirm;
  /// 在市场上架中：删除确认里加一句
  final bool marketListed;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ConfirmNotes.delete(plugin, marketListed: marketListed),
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
