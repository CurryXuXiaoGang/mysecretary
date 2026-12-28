import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../l10n/l10n_ext.dart';
import '../../../../models/plugin.dart';
import '../../../../providers/plugin_reminder_provider.dart';
import '../../../../services/test_mode.dart';
import '../../../../theme/app_theme.dart';
import '../plugin_icon_view.dart';
import '../reminder_access.dart';
import 'basics_fields.dart';
import 'builder_chips.dart';
import 'builder_controller.dart';
import 'builder_flow.dart';
import 'builder_input.dart';
import 'builder_parts.dart';

// 到点提醒：开关、几点、哪几天、说什么、通知的样子

/// 记东西第 5 步：要不要到点提醒你
class LogRemindStep extends StatelessWidget {
  const LogRemindStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final on = controller.draft.remindOn;
    return StepColumn(
      title: l.pluginBuilderRemindTitle,
      children: [
        RemindSwitch(controller, label: l.pluginBuilderRemindSave),
        if (on) ...[
          RemindWhen(controller),
          RemindTextInput(controller),
          RemindNotice(controller),
        ] else
          StepNote(l.pluginBuilderRemindLater),
      ],
    );
  }
}

/// 到点叫我第 2 步：名字，到时候说什么
class RemindSetupStep extends StatelessWidget {
  const RemindSetupStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => StepColumn(
        children: [ExampleChips(controller), BasicsFields(controller), RemindTextInput(controller)],
      );
}

/// 到点叫我第 3 步：什么时候叫你。走到这里就是要提醒，申请一次通知权限
class RemindTimeStep extends ConsumerStatefulWidget {
  const RemindTimeStep(this.controller, {super.key});

  final BuilderController controller;

  @override
  ConsumerState<RemindTimeStep> createState() => _RemindTimeStepState();
}

class _RemindTimeStepState extends ConsumerState<RemindTimeStep> {
  @override
  void initState() {
    super.initState();
    if (!TestMode.active) Future.microtask(() => mounted ? ref.read(pluginReminderProvider.notifier).ask() : null);
  }

  @override
  Widget build(BuildContext context) => StepColumn(
        title: context.l10n.pluginBuilderRemindTimeTitle,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [const ReminderAccess(), RemindWhen(widget.controller)],
          ),
          RemindNotice(widget.controller),
        ],
      );
}

/// 更多设置里的到点提醒：给别的几类加上，样子到最后一步看
class MoreRemind extends StatelessWidget {
  const MoreRemind(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          RemindSwitch(controller, label: context.l10n.pluginBuilderRemindMe),
          if (controller.draft.remindOn) ...[
            RemindWhen(controller),
            RemindTextInput(controller),
            StepNote(context.l10n.pluginBuilderRemindCaution),
          ],
        ],
      );
}

/// 要不要提醒，打开以后响不了的写在下面。打开时申请一次通知权限，「我的」页的「任务提醒」不跟着变
class RemindSwitch extends ConsumerWidget {
  const RemindSwitch(this.controller, {super.key, required this.label});

  final BuilderController controller;
  final String label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // 要一直看着：打开的那一下还没有别处在用它，只读一次的话问到一半就被回收了
    final phone = ref.watch(pluginReminderProvider.notifier);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BuilderCard(
          padding: const EdgeInsets.fromLTRB(12, 4, 8, 4),
          child: Row(
            spacing: 8,
            children: [
              Expanded(child: Text(label, style: AppText.body.copyWith(color: context.colors.textPrimary))),
              Switch(
                value: controller.draft.remindOn,
                onChanged: (v) {
                  controller.edit((d) => turnRemind(d, v, controller.language));
                  if (v && !TestMode.active) phone.ask(); // ignore: discarded_futures
                },
              ),
            ],
          ),
        ),
        if (controller.draft.remindOn) const ReminderAccess(),
      ],
    );
  }
}

/// 几点、哪几天
class RemindWhen extends StatefulWidget {
  const RemindWhen(this.controller, {super.key});

  final BuilderController controller;

  @override
  State<RemindWhen> createState() => _RemindWhenState();
}

class _RemindWhenState extends State<RemindWhen> {
  // 点了"自己选"、还没改动哪几天：那几天还和"每天"一样，但七天要露出来
  late bool _custom = remindDaysOf(widget.controller.draft.remindDays) == RemindDays.custom;

  Future<void> _addTime() async {
    final time = await showTimePicker(context: context, initialTime: const TimeOfDay(hour: 9, minute: 0));
    if (time == null) return;
    String two(int n) => n.toString().padLeft(2, '0');
    widget.controller.edit((d) => addRemindTime(d, '${two(time.hour)}:${two(time.minute)}'));
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = context.colors;
    final controller = widget.controller;
    final d = controller.draft;
    final max = controller.info.limits['remindTimes'] ?? d.remindTimes.length;
    final names = _dayNames(l);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        _Label(l.pluginBuilderRemindTimes),
        Wrap(
          spacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final time in d.remindTimes)
              InputChip(
                label: Text(time),
                labelStyle: AppText.caption.copyWith(color: c.textPrimary),
                side: BorderSide(color: c.border),
                deleteIcon: const Icon(Icons.close, size: 16),
                deleteButtonTooltipMessage: l.pluginDelete,
                onDeleted: () => controller.edit((d) => d.remindTimes = [...d.remindTimes]..remove(time)),
              ),
            if (d.remindTimes.length < max)
              TextButton(onPressed: _addTime, child: Text(l.pluginBuilderRemindAddTime, style: AppText.captionStrong)),
          ],
        ),
        _Label(l.pluginBuilderRemindDays),
        BuilderChips(
          options: [
            (RemindDays.every, l.pluginBuilderRemindEveryDay),
            (RemindDays.workdays, l.pluginBuilderRemindWorkdays),
            (RemindDays.custom, l.pluginBuilderRemindCustom),
          ],
          selected: _custom ? RemindDays.custom : remindDaysOf(d.remindDays),
          onSelected: (v) {
            setState(() => _custom = v == RemindDays.custom);
            if (!_custom) controller.edit((d) => d.remindDays = [...(v == RemindDays.every ? everyDay : workdays)]);
          },
        ),
        if (_custom)
          Wrap(
            spacing: 8,
            children: [
              for (final day in everyDay)
                FilterChip(
                  label: Text(names[day - 1]),
                  selected: d.remindDays.contains(day),
                  showCheckmark: false,
                  labelStyle: AppText.caption.copyWith(color: d.remindDays.contains(day) ? c.primary : c.textPrimary),
                  selectedColor: c.primarySoft,
                  side: BorderSide(color: d.remindDays.contains(day) ? c.primary : c.border),
                  onSelected: (_) => controller.edit((d) => toggleRemindDay(d, day)),
                ),
            ],
          ),
      ],
    );
  }
}

List<String> _dayNames(AppLocalizations l) => l.pluginBuilderRemindDayNames.split(' ');

/// 到时候说什么，可以写几行
class RemindTextInput extends StatelessWidget {
  const RemindTextInput(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) => BuilderInput(
        label: context.l10n.pluginBuilderRemindText,
        value: controller.draft.remindText,
        max: controller.info.limits['remindText'],
        maxLines: 6,
        issue: controller.issueAt('remind.text'),
        onChanged: (v) => controller.edit((d) => d.remindText = v),
      );
}

/// 到时候手机上会显示什么；还没选时间时不画
class RemindNotice extends StatelessWidget {
  const RemindNotice(this.controller, {super.key});

  final BuilderController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final d = controller.draft;
    if (d.remindTimes.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        _Label(l.pluginBuilderRemindPreview),
        LockScreenNotice(
          clock: d.remindTimes.first,
          icon: PluginIcon(glyph: d.glyph, color: d.color),
          title: d.name,
          text: d.remindText,
        ),
        StepNote(l.pluginBuilderRemindCaution),
      ],
    );
  }
}

/// 锁屏上的一条通知。两个系统长得不一样，只画出内容，不照着谁画
class LockScreenNotice extends StatelessWidget {
  const LockScreenNotice({super.key, required this.clock, required this.icon, required this.title, required this.text});

  final String clock;
  final PluginIcon icon;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Container(
      key: const ValueKey('remind-notice'),
      padding: const EdgeInsets.fromLTRB(12, 14, 12, 12),
      decoration: BoxDecoration(color: c.ink, borderRadius: AppRadius.md),
      child: Column(
        spacing: 10,
        children: [
          Text(clock, style: AppText.title.copyWith(color: c.onInk)),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: c.card, borderRadius: AppRadius.md),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                PluginIconView(icon: icon, size: 32),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: AppText.captionStrong.copyWith(color: c.textPrimary)),
                      Text(text, style: AppText.caption.copyWith(color: c.textPrimary)),
                    ],
                  ),
                ),
                Text(context.l10n.pluginBuilderRemindNow, style: AppText.micro.copyWith(color: c.textWeak)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);

  final String text;

  @override
  Widget build(BuildContext context) =>
      Text(text, style: AppText.captionStrong.copyWith(color: context.colors.textSecondary));
}
