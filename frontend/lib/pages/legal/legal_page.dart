import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../l10n/l10n_ext.dart';
import '../../services/legal_service.dart';
import '../../theme/app_theme.dart';

enum LegalType { terms, privacy }

// 服务端下发的协议 HTML 自带浅色样式；深色下在 </head> 前追加一段覆盖样式，浅色原样返回
String themeLegalHtml(String html, AppColors colors, Brightness brightness) {
  if (brightness != Brightness.dark) return html;
  String hex(Color c) => '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
  final style = '<style>'
      ':root{color-scheme:dark}'
      'html,body{background:${hex(colors.background)} !important;color:${hex(colors.textPrimary)} !important}'
      'h1,h2,p,li,strong,td,th{color:inherit !important}'
      'h2{border-bottom-color:${hex(colors.border)} !important}'
      'td,th{border-color:${hex(colors.borderStrong)} !important}'
      'a{color:${hex(colors.primary)} !important}'
      '</style>';
  final head = RegExp('</head>', caseSensitive: false).firstMatch(html);
  if (head == null) return '$style$html';
  return html.replaceRange(head.start, head.start, style);
}

class LegalPage extends StatefulWidget {
  final LegalType type;

  const LegalPage({super.key, required this.type});

  @override
  State<LegalPage> createState() => _LegalPageState();
}

class _LegalPageState extends State<LegalPage> {
  final _service = LegalService();
  late final WebViewController _controller;
  bool _loading = true;
  String? _error;
  String? _html;
  Brightness? _shownBrightness;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.disabled)
      ..setBackgroundColor(Colors.white)
      ..setNavigationDelegate(NavigationDelegate(
        onPageFinished: (_) => setState(() => _loading = false),
        onWebResourceError: (err) => setState(() {
          _loading = false;
          _error = err.description;
        }),
      ));
    _load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final brightness = Theme.of(context).brightness;
    _controller.setBackgroundColor(brightness == Brightness.dark ? context.colors.background : Colors.white);
    if (_html != null && _shownBrightness != brightness) _showHtml();
  }

  Future<void> _showHtml() async {
    final html = _html;
    if (html == null || !mounted) return;
    final brightness = Theme.of(context).brightness;
    _shownBrightness = brightness;
    setState(() => _loading = true);
    await _controller.loadHtmlString(themeLegalHtml(html, context.colors, brightness));
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = widget.type == LegalType.terms
          ? await _service.fetchTerms()
          : await _service.fetchPrivacy();
      _html = data['html'] as String;
      await _showHtml();
    } catch (e) {
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final title = widget.type == LegalType.terms ? l.legalTermsTitle : l.legalPrivacyTitle;
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: Stack(
        children: [
          if (_error != null)
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(l.legalLoadFailed),
                  const SizedBox(height: 12),
                  ElevatedButton(onPressed: _load, child: Text(l.commonRetry)),
                ],
              ),
            )
          else
            WebViewWidget(controller: _controller),
          if (_loading)
            const Center(child: CircularProgressIndicator()),
        ],
      ),
    );
  }
}
