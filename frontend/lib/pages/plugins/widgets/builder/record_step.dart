import 'package:flutter/material.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import 'limit_decoration.dart';

/// Splits option text by half-width comma, full-width comma, and 顿号 (、).
List<String> _splitOptions(String raw) => raw
    .split(RegExp(r'[,，、]'))
    .map((s) => s.trim())
    .where((s) => s.isNotEmpty)
    .toList();

class RecordStep extends StatefulWidget {
  const RecordStep({
    super.key,
    required this.draft,
    required this.limits,
    required this.hasRecords,     // DB 中是否已有记录（影响字段锁定）
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final Map<String, int> limits;
  final bool hasRecords;
  final ValueChanged<RecipeDraft> onDraftChanged;

  @override
  State<RecordStep> createState() => _RecordStepState();
}

class _RecordStepState extends State<RecordStep> {
  late RecipeDraft _draft;

  @override
  void initState() {
    super.initState();
    _draft = widget.draft;
  }

  void _emit() => widget.onDraftChanged(_draft);

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final l = context.l10n;
    final maxFields = widget.limits['fields'] ?? 6;

    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.pluginBuilderRecordTitle,
              style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 12),
          RadioListTile<bool>(
            value: false,
            groupValue: _draft.hasRecord,
            title: Text(l.pluginBuilderRecordNone),
            contentPadding: EdgeInsets.zero,
            onChanged: (_) {
              setState(() { _draft.hasRecord = false; _draft.fields = []; });
              _emit();
            },
          ),
          RadioListTile<bool>(
            value: true,
            groupValue: _draft.hasRecord,
            title: Text(l.pluginBuilderRecordBook),
            contentPadding: EdgeInsets.zero,
            onChanged: (_) {
              setState(() { _draft.hasRecord = true; });
              _emit();
            },
          ),
          if (_draft.hasRecord) ...[
            const SizedBox(height: 8),
            for (int i = 0; i < _draft.fields.length; i++) ...[
              _FieldRow(
                key: ValueKey(_draft.fields[i]),  // 对象标识：增删字段后重建 state
                field: _draft.fields[i],
                limits: widget.limits,
                hasRecords: widget.hasRecords,
                onChanged: (f) {
                  setState(() { _draft.fields[i] = f; });
                  _emit();
                },
                onRemove: () {
                  setState(() { _draft.fields.removeAt(i); });
                  _emit();
                },
              ),
              const SizedBox(height: 8),
            ],
            if (_draft.fields.length < maxFields)
              OutlinedButton(
                onPressed: () {
                  setState(() { _draft.fields.add(RecipeFieldDraft()); });
                  _emit();
                },
                child: Text(l.pluginBuilderAddField(maxFields)),
              ),
          ],
          const SizedBox(height: 16),
          // 底部本地预览
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: c.card,
              borderRadius: AppRadius.md,
              border: Border.all(color: c.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l.pluginBuilderPreviewLabel,
                    style: AppText.captionStrong.copyWith(color: c.textSecondary)),
                if (_draft.hasRecord && _draft.fields.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  for (final f in _draft.fields)
                    Text(f.label.isNotEmpty ? f.label : '—',
                        style: AppText.body.copyWith(color: c.textPrimary)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 单个字段行：StatefulWidget，控制器在 initState 创建
/// hasRecords=true 且 field.key 非空时锁定类型和删除按钮
class _FieldRow extends StatefulWidget {
  const _FieldRow({
    super.key,
    required this.field,
    required this.limits,
    required this.hasRecords,
    required this.onChanged,
    required this.onRemove,
  });

  final RecipeFieldDraft field;
  final Map<String, int> limits;
  final bool hasRecords;
  final ValueChanged<RecipeFieldDraft> onChanged;
  final VoidCallback onRemove;

  @override
  State<_FieldRow> createState() => _FieldRowState();
}

class _FieldRowState extends State<_FieldRow> {
  late TextEditingController _labelCtrl;
  late TextEditingController _unitCtrl;
  late TextEditingController _optionsCtrl;

  @override
  void initState() {
    super.initState();
    _labelCtrl   = TextEditingController(text: widget.field.label);
    _unitCtrl    = TextEditingController(text: widget.field.unit);
    _optionsCtrl = TextEditingController(text: widget.field.options.join(','));
  }

  @override
  void dispose() {
    _labelCtrl.dispose();
    _unitCtrl.dispose();
    _optionsCtrl.dispose();
    super.dispose();
  }

  // key 非空且 DB 有记录 → 锁定类型切换和删除
  bool get _locked => widget.field.key != null && widget.hasRecords;

  /// 选项数量或单项超长时显示的提示文字
  String? _optionsHelperText(BuildContext context) {
    final l = context.l10n;
    final optMax = widget.limits['options'] ?? 6;
    final optLabelMax = widget.limits['optionLabel'] ?? 8;
    final opts = _splitOptions(_optionsCtrl.text);
    if (opts.length > optMax) return l.pluginBuilderTooManyOptions(optMax);
    if (opts.any((opt) => opt.length > optLabelMax)) {
      return l.pluginBuilderOptionTooLong(optLabelMax);
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final l    = context.l10n;
    final field = widget.field;
    final fieldLabelMax = widget.limits['fieldLabel'] ?? 8;
    final unitMax = widget.limits['unit'] ?? 4;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _labelCtrl,
                    decoration: limitDecoration(
                      context,
                      label: l.pluginBuilderFieldLabel,
                      length: _labelCtrl.text.length,
                      max: fieldLabelMax,
                    ),
                    onChanged: (v) {
                      field.label = v;
                      widget.onChanged(field);
                      setState(() {});  // refresh counter
                    },
                  ),
                ),
                const SizedBox(width: 8),
                // 锁定时禁用类型切换
                DropdownButton<RecipeFieldType>(
                  value: field.type,
                  onChanged: _locked
                      ? null
                      : (t) {
                          if (t != null) {
                            field.type = t;
                            widget.onChanged(field);
                          }
                        },
                  items: [
                    DropdownMenuItem(
                        value: RecipeFieldType.text,
                        child: Text(l.pluginBuilderFieldText)),
                    DropdownMenuItem(
                        value: RecipeFieldType.number,
                        child: Text(l.pluginBuilderFieldNumber)),
                    DropdownMenuItem(
                        value: RecipeFieldType.boolean,
                        child: Text(l.pluginBuilderFieldBoolean)),
                    DropdownMenuItem(
                        value: RecipeFieldType.choice,
                        child: Text(l.pluginBuilderFieldChoice)),
                  ],
                ),
                // 锁定时隐藏删除按钮
                if (!_locked)
                  IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: widget.onRemove),
              ],
            ),
            if (field.type == RecipeFieldType.number) ...[
              const SizedBox(height: 6),
              TextField(
                controller: _unitCtrl,
                decoration: limitDecoration(
                  context,
                  label: l.pluginBuilderUnit,
                  length: _unitCtrl.text.length,
                  max: unitMax,
                ),
                onChanged: (v) {
                  field.unit = v;
                  widget.onChanged(field);
                  setState(() {});  // refresh counter
                },
              ),
            ],
            if (field.type == RecipeFieldType.choice) ...[
              const SizedBox(height: 6),
              if (_locked) ...[
                // 锁定的选项：只读展示 + 追加输入
                Text(field.options.join('、'),
                    style: AppText.caption.copyWith(
                        color: context.colors.textSecondary)),
                const SizedBox(height: 4),
                _AppendOptionsField(
                  existingOptions: field.options,
                  limits: widget.limits,
                  onAppend: (newOpts) {
                    field.options = [...field.options, ...newOpts];
                    widget.onChanged(field);
                  },
                ),
              ] else
                TextField(
                  controller: _optionsCtrl,
                  decoration: InputDecoration(
                    labelText: l.pluginBuilderOptions,
                    isDense: true,
                    helperText: _optionsHelperText(context),
                  ),
                  onChanged: (v) {
                    field.options = _splitOptions(v);
                    widget.onChanged(field);
                    setState(() {});  // refresh validation
                  },
                ),
            ],
          ],
        ),
      ),
    );
  }
}

/// 追加选项输入框（用于锁定的 choice 字段）
class _AppendOptionsField extends StatefulWidget {
  const _AppendOptionsField({
    required this.existingOptions,
    required this.onAppend,
    required this.limits,
  });

  final List<String> existingOptions;
  final ValueChanged<List<String>> onAppend;
  final Map<String, int> limits;

  @override
  State<_AppendOptionsField> createState() => _AppendOptionsFieldState();
}

class _AppendOptionsFieldState extends State<_AppendOptionsField> {
  final _ctrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    // 任何输入变化都触发重建（刷新 helperText 验证）
    _ctrl.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  String? _helperText(BuildContext context) {
    final l = context.l10n;
    final optMax = widget.limits['options'] ?? 6;
    final optLabelMax = widget.limits['optionLabel'] ?? 8;
    final pending = _splitOptions(_ctrl.text);
    if (widget.existingOptions.length + pending.length > optMax) {
      return l.pluginBuilderTooManyOptions(optMax);
    }
    if (pending.any((opt) => opt.length > optLabelMax)) {
      return l.pluginBuilderOptionTooLong(optLabelMax);
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _ctrl,
            decoration: InputDecoration(
              hintText: l.pluginBuilderAppendOptionsHint,
              isDense: true,
              helperText: _helperText(context),
            ),
          ),
        ),
        TextButton(
          onPressed: () {
            final newOpts = _splitOptions(_ctrl.text)
                .where((s) => !widget.existingOptions.contains(s))
                .toList();
            if (newOpts.isNotEmpty) {
              widget.onAppend(newOpts);
              _ctrl.clear();
            }
          },
          child: Text(l.pluginBuilderAppendOption),
        ),
      ],
    );
  }
}
