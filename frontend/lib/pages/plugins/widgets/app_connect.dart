import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/l10n_ext.dart';
import '../../../models/plugin.dart';
import '../../../services/api_error.dart';
import '../../../services/api_service.dart';
import '../../../services/link_opener.dart';
import '../../../theme/app_theme.dart';

const _retryAfter = Duration(seconds: 5);

/// 链接是服务端给的，打开前再核对一次：https，主机名是 feishu.cn 或它的子域名
bool _isFeishuLink(String link) {
  final uri = Uri.tryParse(link);
  return uri != null && uri.scheme == 'https' && (uri.host == 'feishu.cn' || uri.host.endsWith('.feishu.cn'));
}

/// 在自己的飞书里建应用来连接：没开始时是说明和按钮，开始后是卡片。
/// 进行到哪以服务端为准，这里只按它说的间隔去查；App 到后台、离开页面就停
class AppConnect extends ConsumerStatefulWidget {
  const AppConnect({
    super.key,
    required this.pluginId,
    required this.connect,
    required this.busy,
    required this.onStart,
    required this.onSettled,
  });

  final String pluginId;
  final PluginAppConnect connect;
  final bool busy;

  /// 安装（如果还没装）并开始连接
  final Future<PluginAppFlow> Function(int accountEpoch) onStart;

  /// 连上了，或者服务端那边已经没有这次连接：重取详情和列表。返回取到没有
  final Future<bool> Function() onSettled;

  @override
  ConsumerState<AppConnect> createState() => _AppConnectState();
}

class _AppConnectState extends ConsumerState<AppConnect> {
  // 这张卡片属于哪个账户；换过账户以后什么都不发、结果也不画
  final _epoch = ApiService().accountEpoch;
  late final AppLifecycleListener _lifecycle;
  late PluginAppFlow? _flow = widget.connect.flow;
  Timer? _timer;
  bool _away = false;
  bool _starting = false;
  bool _checking = false; // 有一次查询还没回来：建表那次要好几秒，别再发第二次
  bool _tapped = false; // 用户点了「查一下」在等结果
  int _turn = 0; // 只认最后一次请求的结果

  bool get _sameAccount => _epoch == ApiService().accountEpoch;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onHide: () {
        _away = true;
        _timer?.cancel();
      },
      onResume: () {
        _away = false;
        if (_flow != null) _check();
      },
    );
    _next();
  }

  @override
  void didUpdateWidget(AppConnect old) {
    super.didUpdateWidget(old);
    if (old.connect == widget.connect) return; // 详情没重取过
    _turn++;
    _flow = widget.connect.flow;
    _next();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _lifecycle.dispose();
    super.dispose();
  }

  void _after(Duration wait, void Function() run) {
    _timer?.cancel();
    if (!_away) _timer = Timer(wait, run);
  }

  /// 按现在这张卡片安排下一次查询
  void _next() {
    _timer?.cancel();
    final flow = _flow;
    if (flow == null) return;
    // 说是连上了，这张卡片却还在：过一会儿查一次，走查到结果的那条路
    final ms = flow.state == 'connected' ? _retryAfter.inMilliseconds : flow.pollAfterMs;
    if (ms != null) _after(Duration(milliseconds: ms), _check);
  }

  /// 点「查一下」：按钮转圈。自动查询正在路上的话，等它的结果
  void _checkNow() {
    setState(() => _tapped = true);
    _check(); // ignore: discarded_futures
  }

  Future<void> _check() async {
    // 正在开始的时候不查：这次查询的结果会盖掉开始的结果
    if (_checking || _starting || !_sameAccount) return;
    _checking = true;
    _timer?.cancel();
    final turn = ++_turn;
    bool stale() => !mounted || turn != _turn || !_sameAccount;
    try {
      final flow = await ApiService().checkAppConnection(widget.pluginId, accountEpoch: _epoch);
      if (stale()) return;
      if (flow == null || flow.state == 'connected') {
        if (flow != null) setState(() => _flow = flow);
        await _settle();
        return;
      }
      setState(() => _flow = flow);
      _next();
    } catch (e) {
      if (stale()) return;
      if (_tapped) _say(errorMessageOf(e));
      // 没网、服务端出错、查得太勤：卡片留着，过一会儿再查。别的拒绝查多少次都一样
      final status = e is DioException ? e.response?.statusCode : null;
      if (status == null || status >= 500 || status == 429) _after(_retryAfter, _check);
    } finally {
      _checking = false;
      if (mounted && _tapped) setState(() => _tapped = false);
    }
  }

  /// 取到详情以后，这张卡片会被换掉或者收到新的内容；取不到就过一会儿再取
  Future<void> _settle() async {
    final turn = _turn;
    final done = await widget.onSettled();
    if (done || !mounted || turn != _turn || !_sameAccount) return;
    _after(_retryAfter, _settle);
  }

  Future<void> _start() async {
    if (!_sameAccount) return;
    setState(() => _starting = true);
    _timer?.cancel();
    final turn = ++_turn;
    try {
      final flow = await widget.onStart(_epoch);
      if (!mounted || turn != _turn || !_sameAccount) return;
      setState(() => _flow = flow);
      _next();
    } catch (e) {
      if (!mounted || !_sameAccount) return;
      _say(errorMessageOf(e));
      _next();
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  void _say(String message) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));

  /// 链接不写进任何日志
  Future<void> _open(String link) async {
    final failed = context.l10n.linkOpenFailed;
    final opened = _isFeishuLink(link) && await ref.read(linkOpenerProvider).open(link);
    if (!opened && mounted) _say(failed);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final flow = _flow;
    final enabled = !widget.busy && !_starting;

    if (flow == null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final note in widget.connect.notes)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(note, style: AppText.caption.copyWith(color: c.textSecondary)),
            ),
          FilledButton(onPressed: enabled ? _start : null, child: Text(widget.connect.buttonLabel)),
        ],
      );
    }

    final waiting = flow.state == 'waiting';
    final link = flow.link;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.card,
        border: Border.all(color: c.border),
        borderRadius: AppRadius.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (waiting) ...[
            Row(
              spacing: 4,
              children: [
                for (var i = 0; i < flow.totalSteps; i++)
                  Expanded(
                    child: Container(
                      key: ValueKey('app-step-$i'),
                      height: 4,
                      decoration: BoxDecoration(
                        color: i < flow.step ? c.primary : c.border,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 12),
          ],
          // 走到下一步、失败了，读屏自己念出来
          Semantics(
            container: true,
            liveRegion: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 8,
              children: [
                Text(flow.title, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
                Text(flow.text, style: AppText.body.copyWith(color: c.textSecondary)),
                if (flow.notice != null) Text(flow.notice!, style: AppText.caption.copyWith(color: c.warning)),
              ],
            ),
          ),
          if (waiting) ...[
            if (link != null) ...[
              const SizedBox(height: 12),
              FilledButton(onPressed: enabled ? () => _open(link) : null, child: Text(flow.openLabel)),
              if (flow.expiresText != null) ...[
                const SizedBox(height: 4),
                Text(flow.expiresText!,
                    textAlign: TextAlign.center, style: AppText.caption.copyWith(color: c.textWeak)),
              ],
            ],
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: enabled && !_tapped ? _checkNow : null,
              child: _tapped
                  ? SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, semanticsLabel: flow.checkLabel),
                    )
                  : Text(flow.checkLabel),
            ),
          ] else if (flow.state == 'failed' && flow.retryLabel != null) ...[
            const SizedBox(height: 12),
            FilledButton(onPressed: enabled ? _start : null, child: Text(flow.retryLabel!)),
          ],
        ],
      ),
    );
  }
}
