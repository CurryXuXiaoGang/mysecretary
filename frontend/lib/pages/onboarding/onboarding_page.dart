import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:permission_handler/permission_handler.dart';
import '../../l10n/l10n_ext.dart';
import '../../providers/auth_provider.dart';
import '../../providers/task_reminder_provider.dart';
import '../../services/analytics/usage.dart';
import '../../services/analytics/usage_events.dart';
import '../../services/calendar_permission.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';

class OnboardingPage extends ConsumerStatefulWidget {
  const OnboardingPage({super.key});

  @override
  ConsumerState<OnboardingPage> createState() => _OnboardingPageState();
}

class _OnboardingPageState extends ConsumerState<OnboardingPage> {
  int _step = 0;
  String _timezone = 'Asia/Shanghai';
  String _morningGreetingTime = '07:00';
  String _nightSummaryTime = '21:00';
  String _sleepStart = '23:00';
  String _sleepEnd = '07:00';
  String _workStart = '09:00';
  String _workEnd = '18:00';
  bool _calendarPermissionGranted = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(reminderStatusProvider.notifier).refresh();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Scaffold(
      appBar: AppBar(
        title: Text(l.onboardingTitle),
        automaticallyImplyLeading: false,
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              LinearProgressIndicator(value: (_step + 1) / 4),
              const SizedBox(height: 32),
              Expanded(child: _buildStep()),
              Padding(
                padding: const EdgeInsets.only(bottom: 24),
                child: SizedBox(
                  width: double.infinity,
                  height: 52,
                  child: ElevatedButton(
                    onPressed: _next,
                    child: Text(_step < 3 ? l.onboardingNext : l.onboardingFinish),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStep() {
    switch (_step) {
      case 0:
        return _buildTimezoneStep();
      case 1:
        return _buildGreetingStep();
      case 2:
        return _buildScheduleStep();
      case 3:
        return _buildCalendarPermStep();
      default:
        return const SizedBox();
    }
  }

  Widget _buildTimezoneStep() {
    final c = context.colors;
    final l = context.l10n;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.onboardingTimezoneTitle, style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text(l.onboardingTimezoneHint, style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 32),
          _timezoneTile(l.onboardingTzShanghai, 'Asia/Shanghai'),
          _timezoneTile(l.onboardingTzHongKong, 'Asia/Hong_Kong'),
        ],
      ),
    );
  }

  Widget _timezoneTile(String label, String value) {
    return RadioListTile<String>(
      title: Text(label),
      value: value,
      groupValue: _timezone,
      onChanged: (v) => setState(() => _timezone = v!),
      contentPadding: EdgeInsets.zero,
    );
  }

  Widget _buildGreetingStep() {
    final c = context.colors;
    final l = context.l10n;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.onboardingGreetingTitle, style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text(l.onboardingGreetingHint, style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 32),
          _timePicker(l.onboardingMorningLabel, _morningGreetingTime, (v) => setState(() => _morningGreetingTime = v)),
          const SizedBox(height: 16),
          _timePicker(l.onboardingNightLabel, _nightSummaryTime, (v) => setState(() => _nightSummaryTime = v)),
        ],
      ),
    );
  }

  Widget _buildScheduleStep() {
    final c = context.colors;
    final l = context.l10n;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.onboardingScheduleTitle, style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text(l.onboardingScheduleHint, style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 32),
          Text(l.onboardingSleepPeriod, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(child: _timePicker(l.onboardingPeriodStart, _sleepStart, (v) => setState(() => _sleepStart = v))),
              const SizedBox(width: 16),
              Expanded(child: _timePicker(l.onboardingPeriodEnd, _sleepEnd, (v) => setState(() => _sleepEnd = v))),
            ],
          ),
          const SizedBox(height: 24),
          Text(l.onboardingWorkPeriod, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(child: _timePicker(l.onboardingPeriodStart, _workStart, (v) => setState(() => _workStart = v))),
              const SizedBox(width: 16),
              Expanded(child: _timePicker(l.onboardingPeriodEnd, _workEnd, (v) => setState(() => _workEnd = v))),
            ],
          ),
        ],
      ),
    );
  }

  Widget _timePicker(String label, String value, ValueChanged<String> onChanged) {
    final c = context.colors;
    return InkWell(
      onTap: () async {
        final parts = value.split(':');
        final time = await showTimePicker(
          context: context,
          initialTime: TimeOfDay(hour: int.parse(parts[0]), minute: int.parse(parts[1])),
        );
        if (time != null) {
          onChanged('${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}');
        }
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: c.card,
          border: Border.all(color: c.border),
          borderRadius: AppRadius.md,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Flexible(child: Text(label, style: AppText.body.copyWith(color: c.textWeak))),
            const SizedBox(width: 8),
            Text(value, style: AppText.bodyStrong.copyWith(color: c.textPrimary)),
          ],
        ),
      ),
    );
  }

  Widget _buildCalendarPermStep() {
    final c = context.colors;
    final l = context.l10n;
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.onboardingCalendarTitle, style: AppText.title.copyWith(color: c.textPrimary)),
          const SizedBox(height: 8),
          Text(l.onboardingCalendarHint, style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 32),
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: c.primarySoft,
              borderRadius: AppRadius.md,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.calendar_month, color: c.primary, size: 32),
                const SizedBox(height: 12),
                Text(l.onboardingCalendarPermTitle, style: AppText.heading.copyWith(color: c.textPrimary)),
                const SizedBox(height: 4),
                Text(l.onboardingCalendarPermHint, style: AppText.body.copyWith(color: c.textSecondary)),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: _calendarPermissionGranted ? null : _requestCalendarPermission,
                    child: Text(_calendarPermissionGranted ? l.onboardingCalendarGranted : l.onboardingCalendarGrant),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          _buildReminderCard(),
          const SizedBox(height: 16),
          Text(l.onboardingSkipHint, style: AppText.caption.copyWith(color: c.textWeak)),
        ],
      ),
    );
  }

  Future<void> _requestCalendarPermission() async {
    final status = await calendarPermissionFor(defaultTargetPlatform).request();
    Usage.permission('calendar', status.isGranted);
    setState(() => _calendarPermissionGranted = status.isGranted);
  }

  Widget _buildReminderCard() {
    final status = ref.watch(reminderStatusProvider);
    if (!status.supported) return const SizedBox.shrink();
    final c = context.colors;
    final l = context.l10n;
    final on = status.active;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(color: c.primarySoft, borderRadius: AppRadius.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.notifications_active_outlined, color: c.primary, size: 32),
          const SizedBox(height: 12),
          Text(l.settingsReminder, style: AppText.heading.copyWith(color: c.textPrimary)),
          const SizedBox(height: 4),
          Text(l.onboardingReminderHint, style: AppText.body.copyWith(color: c.textSecondary)),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              key: const Key('enable-reminder'),
              onPressed: on ? null : _enableReminder,
              child: Text(on ? l.onboardingReminderEnabled : l.onboardingReminderEnable),
            ),
          ),
          if (on && !status.exactAvailable) ...[
            const SizedBox(height: 12),
            Text(l.settingsExactOff, style: AppText.caption.copyWith(color: c.textWeak)),
            TextButton(
              onPressed: () => ref.read(taskReminderSchedulerProvider).openExactAlarmSettings(),
              child: Text(l.settingsExactEnable),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _enableReminder() async {
    final status = await ref.read(reminderStatusProvider.notifier).enable();
    if (!mounted || status.active) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(context.l10n.settingsReminderDenied)),
    );
  }

  void _recordStep(String step, {bool skipped = false}) =>
      Usage.record(UsageEvent.onboardingStep, {'step': step, 'result': skipped ? 'skipped' : 'done'});

  Future<void> _next() async {
    if (_step < 3) {
      _recordStep(const ['timezone', 'greeting', 'schedule'][_step]);
      setState(() => _step++);
    } else {
      try {
        await ref.read(authProvider.notifier).completeOnboarding({
          'timezone': _timezone,
          'morningGreetingTime': _morningGreetingTime,
          'nightSummaryTime': _nightSummaryTime,
          'sleepStartTime': _sleepStart,
          'sleepEndTime': _sleepEnd,
          'workStartTime': _workStart,
          'workEndTime': _workEnd,
        });
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
        }
        return;
      }
      _recordStep('calendar', skipped: !_calendarPermissionGranted);
      if (mounted) context.go('/chat');
    }
  }
}
