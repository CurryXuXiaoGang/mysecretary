import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/plugin_page.dart';
import '../../providers/plugin_page_provider.dart';
import '../../theme/app_theme.dart';
import 'widgets/plugin_block_view.dart';

/// 通用插件页：用同一个页面渲染任何插件的说明书
class PluginPageScreen extends ConsumerWidget {
  const PluginPageScreen({super.key, required this.pluginId});

  final String pluginId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(pluginPageProvider(pluginId));
    return Scaffold(
      appBar: AppBar(title: Text(state.page?.title ?? context.l10n.pluginsTitle)),
      body: _buildBody(context, ref, state),
    );
  }

  Widget _buildBody(BuildContext context, WidgetRef ref, PluginPageState state) {
    if (state.loading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                state.error!,
                style: AppText.body.copyWith(color: context.colors.textSecondary),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () => ref.read(pluginPageProvider(pluginId).notifier).load(),
                child: Text(context.l10n.commonRetry),
              ),
            ],
          ),
        ),
      );
    }

    final page = state.page;
    if (page == null) return const SizedBox.shrink();

    return _PageScroll(
      version: state.version,
      asks: state.fromAction && page.asks,
      child: _PageBlocks(
        // 收到新页面就从头画：输入框和搜索框按新页面重来
        key: ValueKey(state.version),
        fromAction: state.fromAction,
        blocks: page.blocks,
        busy: state.busy,
        onAction: (PluginAction action, {String? text}) async {
          // app:open_detail 由 App 本地处理，不发给服务端
          if (action.isAppAction) {
            if (action.id == 'app:open_detail') {
              final result =
                  await context.push<dynamic>('/plugins/$pluginId');
              if (result == 'deleted' && context.mounted) {
                if (context.canPop()) {
                  context.pop();
                } else {
                  context.go('/plugins');
                }
              }
            }
            return;
          }
          final toast = await ref
              .read(pluginPageProvider(pluginId).notifier)
              .runAction(action, text: text);
          if (toast != null && context.mounted) {
            ScaffoldMessenger.of(context)
                .showSnackBar(SnackBar(content: Text(toast)));
          }
        },
      ),
    );
  }
}

/// 收到新页面就回到顶部。动作换来的页面在问用户一件事（要不要删这条记录）时留在原处：
/// 问的就在刚点的那条下面，由那一组自己滚到看得见；答完也留在原处，好接着往下看
class _PageScroll extends StatefulWidget {
  const _PageScroll({required this.version, required this.asks, required this.child});

  final int version;
  final bool asks;
  final Widget child;

  @override
  State<_PageScroll> createState() => _PageScrollState();
}

class _PageScrollState extends State<_PageScroll> {
  int _fromTop = 0; // 从顶部看起过几次；变了就换一个新的滚动区

  @override
  void didUpdateWidget(_PageScroll old) {
    super.didUpdateWidget(old);
    if (widget.version != old.version && !widget.asks && !old.asks) _fromTop++;
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        key: ValueKey(_fromTop),
        // 底下留出系统导航栏的地方：最后一条记录、点它出来的按钮都不压在导航栏下面
        padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
        child: widget.child,
      );
}

/// 页面上的积木。动作换来的新页面刚出现的半秒里，手指按下的不触发动作：多半是双击的第二下，
/// 落在了用户还没看到的按钮上，比如「删除」。只拦动作，滚动、点输入框照常；
/// 读屏软件和键盘没有「按下」这一步，也照常
class _PageBlocks extends StatefulWidget {
  const _PageBlocks({
    super.key,
    required this.fromAction,
    required this.blocks,
    required this.busy,
    required this.onAction,
  });

  final bool fromAction;
  final List<PluginBlock> blocks;
  final bool busy;
  final PluginActionHandler onAction;

  @override
  State<_PageBlocks> createState() => _PageBlocksState();
}

class _PageBlocksState extends State<_PageBlocks> {
  Timer? _justShown; // 只看它走完没有
  bool _tooSoon = false; // 正在处理的这一下，是在刚出现时按下的

  @override
  void initState() {
    super.initState();
    if (widget.fromAction) _justShown = Timer(const Duration(milliseconds: 500), () {});
  }

  @override
  void dispose() {
    _justShown?.cancel();
    super.dispose();
  }

  // 松手先到这里，接着才触发点击，所以等这次松手处理完再清掉
  void _released(PointerEvent _) => scheduleMicrotask(() => _tooSoon = false);

  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => _tooSoon = _justShown?.isActive ?? false,
        onPointerUp: _released,
        onPointerCancel: _released,
        child: PluginBlocksView(
          blocks: widget.blocks,
          busy: widget.busy,
          onAction: (action, {text}) async {
            if (!_tooSoon) await widget.onAction(action, text: text);
          },
        ),
      );
}
