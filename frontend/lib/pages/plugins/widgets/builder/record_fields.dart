import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import 'builder_controller.dart';
import 'builder_input.dart';
import 'builder_parts.dart';

/// 选项写在一行里，用逗号或顿号分开
List<String> splitOptions(String raw) =>
    raw.split(RegExp('[,，、]')).map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

/// 每次记什么：一项一行，点开改；最少留一项
class RecordFields extends StatelessWidget {
  const RecordFields(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final l = context.l10n;
    final fields = c.draft.fields;
    final max = c.info.limits['fields'] ?? fields.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Text(l.pluginBuilderFieldsTitle, style: AppText.captionStrong.copyWith(color: context.colors.textSecondary)),
        for (final (i, field) in fields.indexed) _FieldCard(c, i, key: ObjectKey(field)),
        if (fields.length < max)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => c.edit((d) => d.fields.add(RecipeFieldDraft())),
              child: Text(l.pluginBuilderAddItem(max), style: AppText.captionStrong),
            ),
          ),
      ],
    );
  }
}

class _FieldCard extends StatefulWidget {
  const _FieldCard(this.controller, this.index, {super.key});

  final BuilderController controller;
  final int index;

  @override
  State<_FieldCard> createState() => _FieldCardState();
}

class _FieldCardState extends State<_FieldCard> {
  late bool _open = _field.label.isEmpty;

  BuilderController get c => widget.controller;
  RecipeFieldDraft get _field => c.draft.fields[widget.index];
  String get _path => 'record.fields.${widget.index}';

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final bad = ['label', 'unit', 'options'].any((part) => c.issueAt('$_path.$part') != null);
    // 有错就展开；改好了也不自己收起，免得正打着字输入框没了
    if (bad) _open = true;
    return BuilderCard(
      padding: EdgeInsets.symmetric(horizontal: 12, vertical: _open ? 8 : 4),
      child: _open ? _editor(context.l10n) : _summary(context.l10n, colors),
    );
  }

  Widget _summary(AppLocalizations l, AppColors colors) {
    final extra = switch (_field.type) {
      RecipeFieldType.number when _field.unit.isNotEmpty => ' · ${_field.unit}',
      RecipeFieldType.choice => ' · ${_field.options.join(l.localeName == 'zh' ? '、' : ', ')}',
      _ => '',
    };
    return InkWell(
      onTap: () => setState(() => _open = true),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        // 一行放不下时，类型那一半换到下一行
        child: Wrap(
          spacing: 8,
          alignment: WrapAlignment.spaceBetween,
          runAlignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(_field.label, style: AppText.body.copyWith(color: colors.textPrimary)),
            Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 8,
              children: [
                Flexible(
                  child: Text(
                    '${_typeName(l, _field.type)}$extra',
                    style: AppText.caption.copyWith(color: colors.textSecondary),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (_field.type == RecipeFieldType.number) _aggMenu(l),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _editor(AppLocalizations l) {
    final limits = c.info.limits;
    void edit(void Function(RecipeFieldDraft f) change) => c.edit((d) => change(d.fields[widget.index]));
    final locked = c.isRecorded(_field);
    final optionSeparator = c.language == 'zh' ? '，' : ', ';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: BuilderInput(
                inputKey: 'field-${widget.index}-label',
                hint: switch (_field.type) {
                  RecipeFieldType.number => l.pluginBuilderFieldHint,
                  RecipeFieldType.text => l.pluginBuilderFieldHintText,
                  RecipeFieldType.boolean => l.pluginBuilderFieldHintBoolean,
                  RecipeFieldType.choice => l.pluginBuilderFieldHintChoice,
                },
                value: _field.label,
                max: limits['fieldLabel'],
                issue: c.issueAt('$_path.label'),
                onChanged: (v) => edit((f) => f.label = v),
              ),
            ),
            if (c.draft.fields.length > 1 && !locked)
              IconButton(
                key: ValueKey('field-${widget.index}-remove'),
                tooltip: l.pluginDelete,
                icon: const Icon(Icons.close, size: 20),
                onPressed: () => c.edit((d) => d.fields.removeAt(widget.index)),
              ),
          ],
        ),
        // 放得下就一行，小屏或大字号时往下换
        Wrap(
          spacing: 8,
          children: [
            _menu<RecipeFieldType>(
              key: 'field-${widget.index}-type',
              value: _field.type,
              items: [for (final t in RecipeFieldType.values) (t, _typeName(l, t))],
              onChanged: locked ? null : (t) => edit((f) => f.type = t),
            ),
            if (_field.type == RecipeFieldType.number) ...[
              SizedBox(
                width: 140,
                child: BuilderInput(
                  inputKey: 'field-${widget.index}-unit',
                  hint: l.pluginBuilderUnitHint,
                  value: _field.unit,
                  issue: c.issueAt('$_path.unit'),
                  onChanged: (v) => edit((f) => f.unit = v),
                ),
              ),
              _aggMenu(l),
            ],
          ],
        ),
        if (_field.type == RecipeFieldType.choice)
          BuilderInput(
            inputKey: 'field-${widget.index}-options',
            hint: l.pluginBuilderOptionsHint,
            value: _field.options.join(optionSeparator),
            same: (text, value) => listEquals(splitOptions(text), splitOptions(value)),
            issue: c.issueAt('$_path.options'),
            onChanged: (v) => edit((f) => f.options = splitOptions(v)),
          ),
      ],
    );
  }

  Widget _aggMenu(AppLocalizations l) => _menu(
        key: 'field-${widget.index}-agg',
        value: _field.latestOnly,
        items: [(false, l.pluginBuilderAggSum), (true, l.pluginBuilderAggLatest)],
        onChanged: (v) => c.edit((d) => d.fields[widget.index].latestOnly = v),
      );

  Widget _menu<T>({
    required String key,
    required T value,
    required List<(T, String)> items,
    required ValueChanged<T>? onChanged,
  }) =>
      DropdownButton<T>(
        key: ValueKey(key),
        value: value,
        underline: const SizedBox.shrink(),
        style: AppText.caption.copyWith(color: context.colors.textPrimary),
        items: [for (final (v, label) in items) DropdownMenuItem(value: v, child: Text(label))],
        onChanged: onChanged == null ? null : (v) => onChanged(v as T),
      );
}

String _typeName(AppLocalizations l, RecipeFieldType type) => switch (type) {
      RecipeFieldType.text => l.pluginBuilderFieldText,
      RecipeFieldType.number => l.pluginBuilderFieldNumber,
      RecipeFieldType.boolean => l.pluginBuilderFieldBoolean,
      RecipeFieldType.choice => l.pluginBuilderFieldChoice,
    };
