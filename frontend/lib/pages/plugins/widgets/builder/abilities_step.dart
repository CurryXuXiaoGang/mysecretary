import 'package:flutter/material.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/recipe_draft.dart';
import '../../../../theme/app_theme.dart';
import 'limit_decoration.dart';

class AbilitiesStep extends StatefulWidget {
  const AbilitiesStep({
    super.key,
    required this.draft,
    required this.limits,
    required this.onDraftChanged,
  });

  final RecipeDraft draft;
  final Map<String, int> limits;
  final ValueChanged<RecipeDraft> onDraftChanged;

  @override
  State<AbilitiesStep> createState() => _AbilitiesStepState();
}

class _AbilitiesStepState extends State<AbilitiesStep> {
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
    final maxAbilities = widget.limits['abilities'] ?? 3;

    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.pluginBuilderAbilitiesTitle,
              style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 12),
          for (int i = 0; i < _draft.abilities.length; i++) ...[
            _AbilityCard(
              key: ValueKey(_draft.abilities[i]),  // 对象标识：增删后重建 state
              ability: _draft.abilities[i],
              draft: _draft,
              limits: widget.limits,
              onChanged: (ab) {
                setState(() { _draft.abilities[i] = ab; });
                _emit();
              },
              onRemove: () {
                setState(() { _draft.abilities.removeAt(i); });
                _emit();
              },
            ),
            const SizedBox(height: 8),
          ],
          if (_draft.abilities.length < maxAbilities)
            OutlinedButton(
              onPressed: () {
                setState(() {
                  _draft.abilities.add(RecipeAbilityDraft());
                });
                _emit();
              },
              child: Text(l.pluginBuilderAddAbility(maxAbilities)),
            ),
          const SizedBox(height: 16),
          // 底部本地预览：每条本事的例句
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
                for (final ab in _draft.abilities) ...[
                  if (ab.example.isNotEmpty || ab.when.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(l.pluginBuilderSayExample(ab.example.isNotEmpty ? ab.example : ab.when),
                        style: AppText.body.copyWith(color: c.textPrimary)),
                  ],
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 单条本事卡片：StatefulWidget，所有文字输入 controller 在 initState 创建
class _AbilityCard extends StatefulWidget {
  const _AbilityCard({
    super.key,
    required this.ability,
    required this.draft,
    required this.limits,
    required this.onChanged,
    required this.onRemove,
  });

  final RecipeAbilityDraft ability;
  final RecipeDraft draft;
  final Map<String, int> limits;
  final ValueChanged<RecipeAbilityDraft> onChanged;
  final VoidCallback onRemove;

  @override
  State<_AbilityCard> createState() => _AbilityCardState();
}

class _AbilityCardState extends State<_AbilityCard> {
  late TextEditingController _whenCtrl;
  late TextEditingController _exampleCtrl;
  late TextEditingController _promptCtrl;
  late TextEditingController _recentDaysCtrl;

  @override
  void initState() {
    super.initState();
    _whenCtrl       = TextEditingController(text: widget.ability.when);
    _exampleCtrl    = TextEditingController(text: widget.ability.example);
    _promptCtrl     = TextEditingController(text: widget.ability.prompt);
    _recentDaysCtrl = TextEditingController(
        text: widget.ability.recentDays > 0
            ? widget.ability.recentDays.toString()
            : '');
  }

  @override
  void dispose() {
    _whenCtrl.dispose();
    _exampleCtrl.dispose();
    _promptCtrl.dispose();
    _recentDaysCtrl.dispose();
    super.dispose();
  }

  String _actionLabel(RecipeAction a, AppLocalizations l) => switch (a) {
        RecipeAction.addRecord    => l.pluginBuilderActionAddRecord,
        RecipeAction.showRecent   => l.pluginBuilderActionShowRecent,
        RecipeAction.askModel     => l.pluginBuilderActionAskModel,
        RecipeAction.suggestTasks => l.pluginBuilderActionSuggestTasks,
      };

  @override
  Widget build(BuildContext context) {
    final l           = context.l10n;
    final ability     = widget.ability;
    final needsRecord = widget.draft.hasRecord;
    final whenMax        = widget.limits['when']       ?? 60;
    final exampleMax     = widget.limits['example']    ?? 30;
    final promptMax      = widget.limits['prompt']     ?? 500;
    final recentDaysMax  = widget.limits['recentDays'] ?? 31;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(
          children: [
            Row(
              children: [
                Text(l.pluginBuilderAbilityAction),
                const SizedBox(width: 8),
                Expanded(
                  child: DropdownButton<RecipeAction>(
                    value: ability.action,
                    isExpanded: true,
                    items: RecipeAction.values
                        .map((a) => DropdownMenuItem(
                            value: a, child: Text(_actionLabel(a, l))))
                        .toList(),
                    onChanged: (a) {
                      if (a != null) {
                        ability.action = a;
                        widget.onChanged(ability);
                      }
                    },
                  ),
                ),
                IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: widget.onRemove),
              ],
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _whenCtrl,
              decoration: limitDecoration(
                context,
                label: l.pluginBuilderWhen,
                length: _whenCtrl.text.length,
                max: whenMax,
              ),
              onChanged: (v) {
                ability.when = v;
                widget.onChanged(ability);
                setState(() {});  // 触发计数器刷新
              },
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _exampleCtrl,
              decoration: limitDecoration(
                context,
                label: l.pluginBuilderExample,
                length: _exampleCtrl.text.length,
                max: exampleMax,
              ),
              onChanged: (v) {
                ability.example = v;
                widget.onChanged(ability);
                setState(() {});  // 触发计数器刷新
              },
            ),
            if (ability.action == RecipeAction.askModel ||
                ability.action == RecipeAction.suggestTasks) ...[
              const SizedBox(height: 6),
              TextField(
                controller: _promptCtrl,
                maxLines: 3,
                decoration: limitDecoration(
                  context,
                  label: l.pluginBuilderPrompt,
                  length: _promptCtrl.text.length,
                  max: promptMax,
                  isDense: false,
                ),
                onChanged: (v) {
                  ability.prompt = v;
                  widget.onChanged(ability);
                  setState(() {});  // refresh counter
                },
              ),
            ],
            if (needsRecord &&
                (ability.action == RecipeAction.showRecent ||
                    ability.action == RecipeAction.suggestTasks)) ...[
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(child: Text(l.pluginBuilderRecentDays)),
                  SizedBox(
                    width: 60,
                    child: TextField(
                      controller: _recentDaysCtrl,
                      decoration: InputDecoration(
                        isDense: true,
                        helperText: (int.tryParse(_recentDaysCtrl.text) ?? 0) >
                                recentDaysMax
                            ? l.pluginBuilderRecentDaysTooMany(recentDaysMax)
                            : null,
                      ),
                      keyboardType: TextInputType.number,
                      onChanged: (v) {
                        ability.recentDays = int.tryParse(v) ?? 0;
                        widget.onChanged(ability);
                        setState(() {});  // refresh validation
                      },
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
