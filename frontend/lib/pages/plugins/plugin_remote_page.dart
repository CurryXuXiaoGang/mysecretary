import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../l10n/l10n_ext.dart';
import '../../models/glyph.dart';
import '../../models/plugin_page.dart';
import '../../providers/plugin_builder_provider.dart';
import '../../providers/plugins_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/clamp_text.dart';
import 'widgets/plugin_block_view.dart';

/// 接一个外部服务：地址和密钥 → 列功能 → 选、起名 → 试一次 → 保存。密钥只在这一页的内存里
class PluginRemotePage extends ConsumerStatefulWidget {
  const PluginRemotePage({super.key});

  @override
  ConsumerState<PluginRemotePage> createState() => _PluginRemotePageState();
}

typedef _Tool = ({String name, String description, bool readOnly, bool canMark});

const _maxTools = 5;

enum _Doing { list, tryOnce, save }

class _PluginRemotePageState extends ConsumerState<PluginRemotePage> {
  final _url = TextEditingController();
  final _header = TextEditingController();
  final _param = TextEditingController();
  /// 对方没标只读、用户标成只是查的
  final _marked = <String>{};
  final _key = TextEditingController();
  final _name = TextEditingController();
  final _glyph = TextEditingController();
  final _message = TextEditingController();
  String _auth = 'none';
  List<_Tool>? _tools;
  final _chosen = <String>[];
  String? _color;
  PluginChatCard? _tried;
  _Doing? _doing;
  String? _error;

  @override
  void dispose() {
    for (final c in [_url, _header, _param, _key, _name, _glyph, _message]) {
      c.dispose();
    }
    super.dispose();
  }

  Map<String, dynamic> get _authJson => {
        'type': _auth,
        if (_auth == 'header') 'header': _header.text.trim(),
        if (_auth == 'query') 'param': _param.text.trim(),
      };
  Map<String, dynamic> get _secret => _auth == 'none' ? {} : {'key': _key.text};

  Map<String, dynamic> _draft(List<String> colors) => {
        'name': _name.text.trim(),
        'glyph': _glyph.text.trim(),
        'color': _color ?? colors.first,
        'url': _url.text.trim(),
        'auth': _authJson,
        'tools': _chosen,
        if (_chosen.any(_marked.contains)) 'readOnlyTools': _chosen.where(_marked.contains).toList(),
      };

  bool get _ready => _chosen.isNotEmpty && _name.text.trim().isNotEmpty && _glyph.text.trim().isNotEmpty;

  /// 连的是哪里变了，列出来的功能就不算数了
  void _reconnect([String? _]) => setState(() {
        _tools = null;
        _chosen.clear();
        _marked.clear();
        _tried = null;
        _error = null;
      });

  Future<void> _run(_Doing what, Future<void> Function() job) async {
    if (_doing != null) return;
    setState(() {
      _doing = what;
      _error = null;
    });
    try {
      await job();
    } catch (e) {
      if (mounted) setState(() => _error = errorMessageOf(e));
    }
    if (mounted) setState(() => _doing = null);
  }

  Future<void> _list() => _run(_Doing.list, () async {
        final url = _url.text.trim();
        final tools = await ApiService().listRemoteTools({'url': url, 'auth': _authJson, ..._secret});
        // 等的时候改了地址的，这份不要
        if (mounted && url == _url.text.trim()) setState(() => _tools = tools);
      });

  Future<void> _try(List<String> colors) => _run(_Doing.tryOnce, () async {
        setState(() => _tried = null);
        final card = await ApiService()
            .tryRemotePlugin({'draft': _draft(colors), ..._secret, 'message': _message.text.trim()});
        if (mounted) setState(() => _tried = card);
      });

  Future<void> _save(List<String> colors) => _run(_Doing.save, () async {
        final id = await ApiService().createRemotePlugin({'draft': _draft(colors), ..._secret});
        await ref.read(pluginsProvider.notifier).load();
        if (mounted) context.pushReplacement('/plugins/$id');
      });

  Widget _field(TextEditingController c, String label, {bool secret = false, int? max, String? helper, ValueChanged<String>? onChanged}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: c,
          obscureText: secret,
          autocorrect: false,
          enableSuggestions: !secret,
          maxLength: max,
          decoration: InputDecoration(labelText: label, counterText: '', helperText: helper),
          onChanged: onChanged ?? (_) => setState(() {}),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final info = ref.watch(pluginBuilderInfoProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l.remoteEntry)),
      body: SafeArea(
        child: info.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => Center(child: Text(errorMessageOf(e))),
          data: (info) => !info.canRemote || info.colors.isEmpty
              ? Center(child: Text(l.remoteNotAllowed))
              : SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _form(info.colors)),
                ),
        ),
      ),
    );
  }

  List<Widget> _form(List<String> colors) {
    final l = context.l10n;
    final c = context.colors;
    final tools = _tools;
    final busy = _doing != null;
    final weak = AppText.caption.copyWith(color: c.textWeak);
    return [
      Text(l.remoteIntro, style: weak),
      const SizedBox(height: 16),
      _field(_url, l.remoteUrl, onChanged: _reconnect),
      if (_url.text.contains('?'))
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Text(l.remoteUrlQuery, style: AppText.caption.copyWith(color: c.danger)),
        ),
      Wrap(
        spacing: 8,
        children: [
          for (final (value, label) in [
            ('none', l.remoteAuthNone),
            ('bearer', l.remoteAuthBearer),
            ('header', l.remoteAuthHeader),
            ('query', l.remoteAuthQuery),
          ])
            ChoiceChip(
              label: Text(label),
              selected: _auth == value,
              onSelected: (_) {
                _auth = value;
                _reconnect();
              },
            ),
        ],
      ),
      const SizedBox(height: 12),
      if (_auth == 'header') _field(_header, l.remoteHeader, onChanged: _reconnect),
      if (_auth == 'query') _field(_param, l.remoteParam, onChanged: _reconnect),
      if (_auth != 'none') _field(_key, l.remoteKey, secret: true, onChanged: _reconnect),
      OutlinedButton(
        onPressed: busy || _url.text.trim().isEmpty ? null : _list,
        child: Text(_doing == _Doing.list ? l.remoteListing : l.remoteList),
      ),
      if (tools != null && tools.isEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(l.remoteNoTools)),
      if (tools != null && tools.isNotEmpty) ...[
        const SizedBox(height: 20),
        Text(l.remotePick, style: AppText.heading),
        for (final tool in tools) ...[
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _chosen.contains(tool.name),
            onChanged: !_chosen.contains(tool.name) && _chosen.length >= _maxTools
                ? null
                : (on) => setState(() {
                      on == true ? _chosen.add(tool.name) : _chosen.remove(tool.name);
                      _tried = null;
                    }),
            title: Text(tool.name, style: AppText.bodyStrong),
            subtitle: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(tool.readOnly ? l.remoteReadOnly : tool.canMark ? l.remoteUnmarked : l.remoteWrites, style: weak),
                if (tool.description.isNotEmpty) ClampText(tool.description, style: AppText.caption),
              ],
            ),
          ),
          if (tool.canMark && _chosen.contains(tool.name))
            CheckboxListTile(
              contentPadding: const EdgeInsets.only(left: 32),
              controlAffinity: ListTileControlAffinity.leading,
              dense: true,
              value: _marked.contains(tool.name),
              onChanged: (on) => setState(() {
                on == true ? _marked.add(tool.name) : _marked.remove(tool.name);
                _tried = null;
              }),
              title: Text(l.remoteMark, style: AppText.caption),
            ),
        ],
        const SizedBox(height: 12),
        _field(_name, l.remoteName, max: 12),
        _field(_glyph, l.remoteGlyph, helper: l.glyphRule, onChanged: (v) {
          // 拼音还没选字时先不动
          if (_glyph.value.composing.isValid && !_glyph.value.composing.isCollapsed) return setState(() {});
          final tidy = cleanGlyph(v);
          if (tidy != v) _glyph.value = TextEditingValue(text: tidy, selection: TextSelection.collapsed(offset: tidy.length));
          setState(() {});
        }),
        Wrap(
          spacing: 8,
          children: [
            for (final hex in colors)
              IconButton(
                isSelected: hex == (_color ?? colors.first),
                onPressed: () => setState(() => _color = hex),
                icon: Icon(Icons.circle_outlined, color: Color(int.parse('FF${hex.substring(1)}', radix: 16))),
                selectedIcon: Icon(Icons.check_circle, color: Color(int.parse('FF${hex.substring(1)}', radix: 16))),
              ),
          ],
        ),
        const SizedBox(height: 12),
        _field(_message, l.remoteTry, max: 500),
        Text(l.remoteTryHint, style: weak),
        const SizedBox(height: 8),
        OutlinedButton(
          onPressed: busy || !_ready || _message.text.trim().isEmpty ? null : () => _try(colors),
          child: Text(_doing == _Doing.tryOnce ? l.remoteTrying : l.remoteTry),
        ),
        if (_tried case final card?) PluginBlocksView(blocks: card.blocks, onAction: (_, {text}) async {}),
      ],
      if (_error case final error?)
        Padding(padding: const EdgeInsets.only(top: 12), child: Text(error, style: AppText.caption.copyWith(color: c.danger))),
      if (tools != null && tools.isNotEmpty) ...[
        const SizedBox(height: 16),
        FilledButton(onPressed: busy || !_ready ? null : () => _save(colors), child: Text(l.remoteSave)),
      ],
    ];
  }
}
