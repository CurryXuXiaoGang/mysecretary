import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../l10n/l10n_ext.dart';

/// 注入点：方便测试时替换真实的 launchUrl
typedef LaunchUrlFn = Future<bool> Function(Uri url, {LaunchMode mode});

/// 封装外部链接打开，只用 externalApplication 模式
class LinkOpener {
  final LaunchUrlFn _launch;

  LinkOpener({LaunchUrlFn? launch})
      : _launch = launch ?? ((uri, {mode = LaunchMode.platformDefault}) => launchUrl(uri, mode: mode));

  /// 用系统浏览器打开 url；URL 无效或打开失败时返回 false
  Future<bool> open(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null || (!uri.scheme.startsWith('http'))) return false;
    try {
      return await _launch(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }
}

final linkOpenerProvider = Provider<LinkOpener>((ref) => LinkOpener());

/// 打开链接，失败时用 SnackBar 提示「打不开这个链接」
Future<void> openLinkOrToast(BuildContext context, WidgetRef ref, String url) async {
  final success = await ref.read(linkOpenerProvider).open(url);
  if (!success && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(context.l10n.linkOpenFailed)),
    );
  }
}
