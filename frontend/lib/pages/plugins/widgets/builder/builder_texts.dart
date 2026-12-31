import '../../../../l10n/app_localizations.dart';
import 'builder_flow.dart';

/// 一处问题怎么说：没填的说还差什么，不对的说哪里不对
String issueText(AppLocalizations l, StepIssue issue) {
  final max = issue.max ?? 0;
  if (issue.path.endsWith('.when')) return l.pluginBuilderWhenTooLong;
  return switch (issue.problem) {
    BuilderProblem.name => l.pluginBuilderNeedName,
    BuilderProblem.glyph => l.pluginBuilderNeedGlyph,
    BuilderProblem.intro => l.pluginBuilderNeedIntro,
    BuilderProblem.fields || BuilderProblem.fieldLabel => l.pluginBuilderNeedFields,
    BuilderProblem.saves => l.pluginBuilderNeedSaves,
    BuilderProblem.options => l.pluginBuilderNeedOptions,
    BuilderProblem.talk => l.pluginBuilderNeedTalk,
    BuilderProblem.prompt => l.pluginBuilderNeedRequest,
    BuilderProblem.pool => l.pluginBuilderNeedLines,
    BuilderProblem.pageText => l.pluginBuilderNeedPageText,
    BuilderProblem.nothing => l.pluginBuilderNeedAnything,
    BuilderProblem.tooLong => l.pluginBuilderTooLong(max),
    BuilderProblem.duplicate => l.pluginBuilderDuplicate,
    BuilderProblem.tooMany => l.pluginBuilderTooManyItems(max),
    BuilderProblem.tooManyAbilities => l.pluginBuilderTooManyDoes(max),
    BuilderProblem.tooFewOptions => l.pluginBuilderTooFewOptions,
    BuilderProblem.tooManyOptions => l.pluginBuilderTooManyOptions(max),
    BuilderProblem.optionTooLong => l.pluginBuilderOptionTooLong(max),
    BuilderProblem.optionDuplicate => l.pluginBuilderOptionDuplicate,
    BuilderProblem.optionLocked => l.pluginBuilderOptionLocked,
    BuilderProblem.tooManyLines => l.pluginBuilderTooManyPool(max),
    BuilderProblem.lineTooLong => l.pluginBuilderLineTooLong(int.parse(issue.path.split('.').last) + 1, max),
    BuilderProblem.pagePool => l.pluginBuilderPageNeedsLines,
    BuilderProblem.remindTime => l.pluginBuilderNeedRemindTime,
    BuilderProblem.remindDay => l.pluginBuilderNeedRemindDay,
    BuilderProblem.remindText => l.pluginBuilderNeedRemindText,
    BuilderProblem.tooManyTimes => l.pluginBuilderTooManyTimes(max),
    BuilderProblem.planMissing => l.pluginBuilderNeedPlan,
    BuilderProblem.planStageName => l.pluginBuilderNeedPlanStageName,
    BuilderProblem.planPractice => l.pluginBuilderNeedPlanPractice,
    BuilderProblem.planOutcome => l.pluginBuilderNeedPlanOutcome,
    BuilderProblem.planTooOften => l.pluginBuilderPlanTooOften(max),
    BuilderProblem.planTooLong => l.pluginBuilderPlanTooLong(max),
  };
}

/// 这一处有没有自己的输入框（不对的标在输入框下面，一周练太多次的标在那一段的卡上）；没有的写在按钮上方
bool _hasInput(String path) =>
    !const {'record.fields', 'abilities', 'page.show', 'plan.stages'}.contains(path) && !path.endsWith('.when');

/// 按钮上方的几行：没有输入框可标的问题一条一行，然后是"还差：……"（同样的话只说一遍）
List<String> footerLines(AppLocalizations l, List<StepIssue> issues) {
  final missing = {for (final i in issues) if (i.missing) issueText(l, i)};
  return [
    for (final i in issues)
      if (!i.missing && !_hasInput(i.path)) issueText(l, i),
    if (missing.isNotEmpty) l.pluginBuilderMissing(missing.join(l.localeName == 'zh' ? '、' : ', ')),
  ];
}
