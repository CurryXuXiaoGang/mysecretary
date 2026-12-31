// App 记的界面事件。唯一清单是后端的 backend/src/analytics/events.json，
// 改这里要两边一起改（test/usage_manifest_test.dart 逐项对照）

/// 字段只有这几种，没有自由文字：用户写的内容进不来
sealed class UsageField {
  const UsageField({this.optional = false});
  final bool optional;
  bool accepts(Object? value);
}

class UsageChoice extends UsageField {
  const UsageChoice(this.values, {super.optional});
  final List<String> values;
  @override
  bool accepts(Object? value) => values.contains(value);
}

class UsageFlag extends UsageField {
  const UsageFlag();
  @override
  bool accepts(Object? value) => value is bool;
}

class UsageCount extends UsageField {
  const UsageCount();
  @override
  bool accepts(Object? value) => value is int && value >= 0 && value <= 1000000000;
}

class UsagePage extends UsageField {
  const UsagePage({super.optional});
  @override
  bool accepts(Object? value) => usagePages.contains(value);
}

enum UsageEvent {
  appOpen('app_open', {
    'source': UsageChoice(['icon', 'task_reminder', 'plugin_reminder', 'web']),
    'cold': UsageFlag(),
  }),
  appBackground('app_background', {'duration_s': UsageCount()}),
  screenView('screen_view', {'screen': UsagePage(), 'from': UsagePage(optional: true)}),
  appError('app_error', {
    'kind': UsageChoice(['dart', 'js', 'native']),
  }),
  onboardingStep('onboarding_step', {
    'step': UsageChoice(['timezone', 'greeting', 'schedule', 'calendar']),
    'result': UsageChoice(['done', 'skipped']),
  }),
  permissionResult('permission_result', {
    'permission': UsageChoice(['calendar', 'notification', 'microphone']),
    'granted': UsageFlag(),
  }),
  signedOut('signed_out', {}),
  voiceInput('voice_input', {
    'result': UsageChoice(['filled', 'cancelled', 'failed']),
    'duration_s': UsageCount(),
  }),
  replySpoken('reply_spoken', {}),
  textCopied('text_copied', {
    'what': UsageChoice(['message', 'card', 'note', 'email']),
  }),
  calendarViewed('calendar_viewed', {
    'view': UsageChoice(['month', 'day']),
  }),
  reminderOpened('reminder_opened', {
    'kind': UsageChoice(['task', 'plugin']),
  }),
  reviewViewed('review_viewed', {'month_offset': UsageCount()}),
  pluginBuilderStep('plugin_builder_step', {
    'step': UsageChoice([
      'purpose', 'logSetup', 'logTalk', 'logDaily', 'logRemind', 'dailySetup', 'dailyContent', //
      'writeSetup', 'writeTalk', 'inboxSetup', 'remindSetup', 'remindTime', 'planWish', 'planStages', 'result', 'more',
    ]),
    'purpose': UsageChoice(['log', 'daily', 'write', 'inbox', 'remind', 'practice'], optional: true),
  }),
  billingViewed('billing_viewed', {
    'from': UsageChoice(['banner', 'settings']),
  });

  const UsageEvent(this.wire, this.fields);

  /// 发给后端的名字
  final String wire;
  final Map<String, UsageField> fields;

  /// 只留清单里有、取值也对的字段
  Map<String, Object> clean(Map<String, Object?> props) => {
        for (final MapEntry(:key, :value) in props.entries)
          if (value != null && (fields[key]?.accepts(value) ?? false)) key: value,
      };
}

/// 能记的页面模板（两端路由的并集）。加新路由要同时加进后端清单的 pages
const usagePages = {
  '/', '/login', '/register', '/forgot-password', '/offline', '/onboarding', '/chat', '/calendar', '/settings', //
  '/billing', '/task/:id', '/review', '/about', '/feedback', '/legal/terms', '/legal/privacy', '/legal/reconfirm',
  '/ask/:id', '/plugin/:id', '/plugins', '/plugins/new', '/plugins/:id/edit', '/plugins/:id', '/settings/plugins',
};
