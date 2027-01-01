// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appName => 'mysecretary';

  @override
  String get tabChat => 'Chat';

  @override
  String get tabCalendar => 'Calendar';

  @override
  String get tabMine => 'Me';

  @override
  String get settingsLanguage => 'Language';

  @override
  String get languageSheetTitle => 'Choose language';

  @override
  String get errorGeneric => 'Something went wrong. Please try again later.';

  @override
  String get errorNetwork =>
      'Network connection failed. Check your connection and try again.';

  @override
  String get errorThrottled => 'Too many attempts. Please try again later.';

  @override
  String get errorValidation =>
      'Please check that everything is filled in correctly.';

  @override
  String get commonCancel => 'Cancel';

  @override
  String get commonRetry => 'Retry';

  @override
  String get commonConfirm => 'Confirm';

  @override
  String get commonClose => 'Close';

  @override
  String get commonSubmit => 'Submit';

  @override
  String get commonClear => 'Clear';

  @override
  String get commonSave => 'Save';

  @override
  String get commonCopy => 'Copy';

  @override
  String get commonCopied => 'Copied';

  @override
  String get copyHint => 'Long-press a message or card to copy';

  @override
  String get nameEnter => 'Enter a name';

  @override
  String get nameTooLong => 'Names can be at most 20 characters';

  @override
  String get nameBadChars => 'Names can\'t contain line breaks';

  @override
  String get nameSaveFailed => 'Couldn\'t save. Please try again later.';

  @override
  String get authEmail => 'Email';

  @override
  String get authEmailCode => 'Email code';

  @override
  String get authPassword => 'Password';

  @override
  String get authNewPassword => 'New password';

  @override
  String get authSetPassword => 'Set a password';

  @override
  String get authPasswordHint => '8–64 characters, with letters and numbers';

  @override
  String get authPasswordTooShort => 'Password must be at least 8 characters';

  @override
  String get authPasswordTooLong => 'Password can be at most 64 characters';

  @override
  String get authPasswordNeedsBoth => 'Password needs both letters and numbers';

  @override
  String get authCodeSent => 'Code sent. Check your email (it may be in spam).';

  @override
  String get authCodeSendFailed =>
      'Couldn\'t send the code. Please try again later.';

  @override
  String get authGetCode => 'Get code';

  @override
  String authResendIn(int seconds) {
    return 'Resend in ${seconds}s';
  }

  @override
  String get authEnterValidEmail => 'Enter a valid email address';

  @override
  String get authEnterEmailFirst => 'Enter a valid email address first';

  @override
  String get authEnterCode => 'Enter the 6-digit code from your email';

  @override
  String get authNickname => 'Nickname';

  @override
  String get authEnterNickname => 'Enter a nickname';

  @override
  String get authNicknameTooLong => 'Nickname can be at most 20 characters';

  @override
  String get authNicknameBadChars => 'Nickname can\'t contain line breaks';

  @override
  String get loginTagline => 'Manage your tasks and schedule in plain language';

  @override
  String get loginSubmit => 'Log in';

  @override
  String get loginPasswordRequired => 'Enter your password';

  @override
  String get loginFailed => 'Login failed. Please try again.';

  @override
  String get loginMfaCode => 'Two-step code';

  @override
  String get loginMfaHint =>
      'Enter the 6-digit code from your authenticator app';

  @override
  String loginRetryInSeconds(int seconds) {
    return ' (try again in $seconds s)';
  }

  @override
  String loginRetryInMinutes(int minutes) {
    return ' (try again in $minutes min)';
  }

  @override
  String loginRetryInHours(int hours) {
    return ' (try again in $hours h)';
  }

  @override
  String loginRetryInHoursMinutes(int hours, int minutes) {
    return ' (try again in $hours h $minutes min)';
  }

  @override
  String get offlineTitle => 'Can\'t connect right now';

  @override
  String get offlineKept =>
      'You\'re still signed in. Pick up where you left off once you\'re connected.';

  @override
  String get loginGoRegister => 'Create an account';

  @override
  String get loginForgotPassword => 'Forgot password?';

  @override
  String get loginAgreementPrefix => 'By logging in, you agree to our ';

  @override
  String get legalTermsLink => 'Terms of Service';

  @override
  String get legalPrivacyLink => 'Privacy Policy';

  @override
  String get legalAnd => ' and ';

  @override
  String get registerTitle => 'Create account';

  @override
  String get registerAgreeFirst =>
      'Please agree to the Terms of Service and Privacy Policy first';

  @override
  String get registerAgreementPrefix => 'I have read and agree to the ';

  @override
  String get registerFailed => 'Sign-up failed. Please try again.';

  @override
  String get registerSubmit => 'Sign up and log in';

  @override
  String get forgotTitle => 'Reset password';

  @override
  String get forgotEmailLabel => 'Email you signed up with';

  @override
  String get forgotEmailFirst => 'Enter the email you signed up with first';

  @override
  String get forgotDone => 'Password reset. Log in with your new password.';

  @override
  String get forgotFailed => 'Reset failed. Please try again.';

  @override
  String get forgotSubmit => 'Reset password';

  @override
  String get chatGreetingEvening =>
      'How did today go? I can sum it up for you, and we can check what to prepare for tomorrow.';

  @override
  String get chatGreetingMorningEmpty =>
      'Good morning! Nothing planned for today yet. Tell me what you\'d like to do and I\'ll plan it.';

  @override
  String get chatGreetingProgress =>
      'How\'s it going? Anything to adjust in today\'s plan?';

  @override
  String chatGreetingMorning(String titles, String more) {
    return 'Good morning! Here\'s your plan for today:\n$titles$more\n\nAnything to adjust?';
  }

  @override
  String chatGreetingStartTime(String time) {
    return ' ($time)';
  }

  @override
  String chatGreetingTotal(int count) {
    return '…$count in total';
  }

  @override
  String chatTimeYesterday(String time) {
    return 'Yesterday $time';
  }

  @override
  String get chatTitleStreaming => 'Thinking…';

  @override
  String get chatTitleIdle => 'Here whenever you need me';

  @override
  String get chatTtsOn => 'Turn on voice replies';

  @override
  String get chatTtsOff => 'Turn off voice replies';

  @override
  String get chatInputHint => 'What would you like to plan…';

  @override
  String get chatInputHintNoCredits => 'Not enough points. Top up first.';

  @override
  String get chatNoCreditsBanner =>
      'Out of points. Tap to top up and keep going.';

  @override
  String get chatTooLong =>
      'That\'s too long. Shorten it or split it into a few messages.';

  @override
  String get chatSend => 'Send';

  @override
  String get inlineChatExpand => 'Expand chat';

  @override
  String get inlineChatCollapse => 'Collapse chat';

  @override
  String get inlineChatHintCalendar => 'Tell your secretary about this day…';

  @override
  String get inlineChatHintTask => 'Tell your secretary about this task…';

  @override
  String get inlineChatHintReview => 'Tell your secretary about this month…';

  @override
  String get taskDeleteAction => 'Delete';

  @override
  String get taskDeleteTooltip => 'Delete task';

  @override
  String voiceStatusRecording(int seconds) {
    return 'Release to insert · ${seconds}s';
  }

  @override
  String get voiceHintSend => '↑ Swipe up to send';

  @override
  String get voiceHintEdit => '↓ Swipe down to edit';

  @override
  String get voiceSendIncomplete =>
      'The result may be incomplete. Check it, then send.';

  @override
  String get voiceSendBusy => 'Still replying. Tap send in a moment.';

  @override
  String get voiceClear => 'Clear this voice input';

  @override
  String get voiceGestureHint =>
      'Next time: swipe up while holding to send, down to edit';

  @override
  String get voiceStatusSend => '↑ Release to send';

  @override
  String get voiceStatusEdit => '↓ Release to edit';

  @override
  String get voiceStatusSending => 'Processing, will send…';

  @override
  String get voiceMicLabel => 'Voice input';

  @override
  String get voiceMicStopHint => 'Double tap to finish';

  @override
  String get voiceStatusProcessing => 'Processing…';

  @override
  String get voiceErrorPermission =>
      'Microphone access is required for voice input. Please enable it in system settings.';

  @override
  String get voiceErrorBusy =>
      'Voice service is busy. Try again later or use the keyboard.';

  @override
  String get voiceErrorNoSound => 'Nothing heard. Please try again.';

  @override
  String get voiceErrorUnavailable =>
      'Voice recognition is temporarily unavailable. Use the keyboard instead.';

  @override
  String get voiceErrorEmpty => 'Couldn\'t catch that. Please try again.';

  @override
  String get voiceErrorLimit => '60-second limit reached';

  @override
  String get chatProactiveLabel => 'Smart greeting';

  @override
  String get taskLevelYear => 'Year';

  @override
  String get taskLevelMonth => 'Month';

  @override
  String get taskLevelWeek => 'Week';

  @override
  String get taskLevelDay => 'Day';

  @override
  String get taskLevelUnknown => 'Unknown';

  @override
  String taskLevelTask(String level) {
    return '$level-level task';
  }

  @override
  String get taskStatusDone => 'Done';

  @override
  String get taskStatusCancelled => 'Cancelled';

  @override
  String get taskStatusNotStarted => 'Not started';

  @override
  String get taskStatusInProgress => 'In progress';

  @override
  String get taskStatusUnconfirmed => 'Unconfirmed';

  @override
  String get taskStatusMissed => 'Missed';

  @override
  String taskStatusMissedNote(String note) {
    return 'Missed · $note';
  }

  @override
  String get calendarTitle => 'My Calendar';

  @override
  String get calendarToday => 'Today';

  @override
  String calendarProgress(int done, int total) {
    return '$done / $total done';
  }

  @override
  String calendarTaskCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count items',
      one: '$count item',
    );
    return '$_temp0';
  }

  @override
  String get calendarAllDone => 'All done';

  @override
  String calendarAbout(int minutes) {
    return '~$minutes min';
  }

  @override
  String calendarCheckDone(String title) {
    return '\"$title\" is done. Tap to undo.';
  }

  @override
  String calendarCheckUndo(String title) {
    return 'Mark \"$title\" as done';
  }

  @override
  String get calendarEmpty => 'Nothing planned';

  @override
  String get calendarEmptyHint => 'Add tasks by chatting';

  @override
  String get taskDetailTitle => 'Task detail';

  @override
  String get taskDetailNotFound => 'Task not found';

  @override
  String get taskDetailAncestorsLabel => 'From';

  @override
  String get taskDetailTimeRange => 'Time';

  @override
  String get taskDetailPeriodLabel => 'Period';

  @override
  String taskDetailPeriodRange(String start, String end) {
    return '$start to $end';
  }

  @override
  String get taskDetailEstimate => 'Estimated time';

  @override
  String taskDetailEstimateValue(int minutes) {
    return 'About $minutes minutes';
  }

  @override
  String get taskDetailStatus => 'Status';

  @override
  String get taskDetailLoadFailed => 'Couldn\'t load. Please try again later.';

  @override
  String get taskDetailMarkAsDone => 'Mark as done';

  @override
  String get taskDetailPlanStopped =>
      'The practice plan behind this goal is no longer available, so nothing more will be scheduled. What\'s already on your calendar stays.';

  @override
  String get taskDetailNotes => 'Notes';

  @override
  String get settingsDefaultNickname => 'User';

  @override
  String get settingsAccountBadge => 'Personal assistant account';

  @override
  String get settingsSectionAssistant => 'Assistant';

  @override
  String get settingsAssistantAvatar => 'Assistant avatar';

  @override
  String get settingsAssistantAvatarHint =>
      'Tap to change the assistant\'s look';

  @override
  String get settingsAssistantName => 'Assistant name';

  @override
  String get settingsNicknameDialogTitle => 'Change nickname';

  @override
  String get settingsVoiceReply => 'Voice replies';

  @override
  String get settingsVoiceReplyHint => 'Read replies aloud automatically';

  @override
  String get settingsHabit => 'Habits the assistant remembers';

  @override
  String get settingsHabitHint => 'View or clear saved preferences';

  @override
  String get settingsSectionTime => 'Time preferences';

  @override
  String get settingsMorningGreeting => 'Morning greeting';

  @override
  String get settingsNightSummary => 'Evening summary';

  @override
  String get settingsSleepStart => 'Sleep starts';

  @override
  String get settingsSleepEnd => 'Sleep ends';

  @override
  String get settingsWorkStart => 'Work starts';

  @override
  String get settingsWorkEnd => 'Work ends';

  @override
  String get settingsSectionSystem => 'System';

  @override
  String get settingsCalendarPermission => 'Calendar permission';

  @override
  String get settingsCalendarPermissionHint =>
      'Allow adding tasks to your calendar';

  @override
  String get reminderChannelName => 'Task reminders';

  @override
  String get pluginReminderChannelName => 'Plugin reminders';

  @override
  String get settingsReminder => 'Task reminders';

  @override
  String get settingsReminderPermissionOff => 'Notification permission is off';

  @override
  String get settingsReminderHint => 'Notify me when a task starts';

  @override
  String get settingsOpenSystemSettings => 'Open system settings';

  @override
  String get settingsExactOff =>
      'Exact reminders are off, so notifications may be a few minutes late';

  @override
  String get settingsExactEnable => 'Turn on exact reminders';

  @override
  String get settingsReminderDenied =>
      'Notification permission wasn\'t granted, so task reminders are off';

  @override
  String get settingsReminderDialogBody =>
      'Notification permission is needed to remind you when tasks start. Turn it on in system settings.';

  @override
  String get settingsGoToSettings => 'Open settings';

  @override
  String get settingsUsageStats => 'Usage statistics';

  @override
  String get settingsUsageStatsHint =>
      'Records which features you use, never what you write';

  @override
  String get settingsSectionAbout => 'About';

  @override
  String get settingsFeedback => 'Feedback';

  @override
  String get settingsFeedbackHint => 'Report a problem or share an idea';

  @override
  String get settingsAboutUs => 'About us';

  @override
  String get legalTermsTitle => 'Terms of Service';

  @override
  String get legalPrivacyTitle => 'Privacy Policy';

  @override
  String get settingsSectionAccount => 'Account';

  @override
  String get settingsLogout => 'Log out';

  @override
  String get settingsLogoutConfirm => 'Log out? You\'ll need to log in again.';

  @override
  String get settingsLogoutAction => 'Log out';

  @override
  String get settingsDeleteAccount => 'Delete account';

  @override
  String get settingsDeleteFailed =>
      'Couldn\'t delete the account. Please try again later.';

  @override
  String settingsBalance(int balance) {
    String _temp0 = intl.Intl.pluralLogic(
      balance,
      locale: localeName,
      other: '$balance points',
      one: '$balance point',
    );
    return '$_temp0';
  }

  @override
  String settingsEstimatedReplies(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count AI replies',
      one: '$count AI reply',
    );
    return '≈ $_temp0';
  }

  @override
  String get settingsTopUp => 'Top up';

  @override
  String get testBannerText => 'Test account · cleared daily at 04:00';

  @override
  String get testBannerSwitchBack => 'Back to my account';

  @override
  String get settingsSwitchToTest => 'Switch to test account';

  @override
  String get settingsSwitchBack => 'Back to my account';

  @override
  String get settingsResetTestData => 'Clear test data';

  @override
  String get settingsResetTestConfirm =>
      'Chats, tasks and installed plugins in the test account will be deleted and points restored to the starting balance. Clear now?';

  @override
  String get settingsResetTestAction => 'Clear';

  @override
  String get settingsResetTestDone => 'Test data cleared';

  @override
  String get settingsResetTestFailed =>
      'Couldn\'t clear. Please try again later.';

  @override
  String get settingsSwitchFailed =>
      'Couldn\'t switch. Please try again later.';

  @override
  String get settingsTestNoDeviceEffects =>
      'The test account doesn\'t write to your calendar or send notifications';

  @override
  String get settingsDeleteWarning =>
      'Your account will be deactivated immediately. Chat history, tasks, and calendar data will be deleted, along with your likes, saved posts, and comments on the blog. If you are a blog author, all your posts and images will be deleted too; to keep your posts, stop being an author on the blog first. Plugins you listed in the plugin market will stop working too, and people who installed them can no longer use them. This cannot be undone. Orders and credit history will be kept anonymously. Delete your account?';

  @override
  String get settingsDeleteConfirm => 'Delete account';

  @override
  String get settingsHabitEmpty =>
      'The assistant hasn\'t learned your habits yet. Tell it your preferences in chat and it\'ll remember them.';

  @override
  String get settingsHabitClearHint =>
      'After clearing, the assistant won\'t use these preferences. It\'ll build a new profile as you chat.';

  @override
  String get settingsHabitClearFailed =>
      'Couldn\'t clear. Please try again later.';

  @override
  String get settingsHabitCleared => 'Cleared saved preferences.';

  @override
  String get feedbackPublicNotice =>
      'Content will be posted anonymously on GitHub. Do not include personal information.';

  @override
  String get feedbackBody =>
      'Tell us about any issues or features you\'d like.';

  @override
  String get feedbackCategoryBug => 'Problem';

  @override
  String get feedbackCategoryIdea => 'Suggestion';

  @override
  String get feedbackCategoryOther => 'Other';

  @override
  String get feedbackHint => 'Describe your issue or idea';

  @override
  String get feedbackSubmitFailed =>
      'Couldn\'t submit. Please try again later.';

  @override
  String get feedbackSuccess => 'Received, thanks for the feedback.';

  @override
  String get aboutProductName => 'mysecretary';

  @override
  String get aboutTagline => 'Your smart schedule assistant';

  @override
  String get aboutVersion => 'App version';

  @override
  String get aboutUpdated => 'Last updated';

  @override
  String get aboutUpdatedValue => 'December 2026';

  @override
  String get aboutSectionProduct => 'About the product';

  @override
  String get aboutProductBody =>
      'mysecretary is a smart scheduling app built around natural conversation. Just tell the assistant your plans in everyday language and it breaks them into tasks, arranges your time, and syncs everything to your calendar.\n\nWhether it\'s a yearly goal, a project plan, or today\'s to-do list, mysecretary helps you stay on top of it.';

  @override
  String get aboutSectionFeatures => 'Key features';

  @override
  String get aboutSectionContact => 'Contact us';

  @override
  String get aboutContactEmail => 'Email';

  @override
  String get aboutCopyright =>
      '© 2026 mysecretary open-source project. All rights reserved.';

  @override
  String get aboutFeatureNatural => 'Natural language';

  @override
  String get aboutFeatureNaturalHint => 'Manage tasks by chatting';

  @override
  String get aboutFeatureBreakdown => 'AI breakdown';

  @override
  String get aboutFeatureBreakdownHint => 'Splits big goals into steps';

  @override
  String get aboutFeatureCalendar => 'Calendar sync';

  @override
  String get aboutFeatureCalendarHint => 'Tasks sync to your calendar';

  @override
  String get aboutFeatureVoice => 'Voice';

  @override
  String get aboutFeatureVoiceSwipeHint => 'Hold to talk, swipe up to send';

  @override
  String get legalLoadFailed => 'Couldn\'t load. Check your connection.';

  @override
  String get legalAndSpaced => ' and ';

  @override
  String get legalReconfirmTitle => 'Terms updated';

  @override
  String get legalReconfirmBody =>
      'We\'ve updated our Terms of Service and Privacy Policy. Please review and confirm.';

  @override
  String get legalReconfirmRead => 'Please read: ';

  @override
  String get legalReconfirmAgree => 'I have read and agree to the ';

  @override
  String get legalReconfirmSubmit => 'Confirm and continue';

  @override
  String get legalReconfirmFailed => 'That didn\'t work. Please try again.';

  @override
  String get onboardingTitle => 'Initial setup';

  @override
  String get onboardingTimezoneTitle => 'Confirm time zone';

  @override
  String get onboardingTimezoneHint =>
      'Make sure your schedule times are accurate';

  @override
  String get onboardingTzShanghai => 'Asia/Shanghai (China Standard Time)';

  @override
  String get onboardingTzHongKong => 'Asia/Hong Kong';

  @override
  String get onboardingGreetingTitle => 'Set greeting times';

  @override
  String get onboardingGreetingHint =>
      'The assistant greets you at a good time';

  @override
  String get onboardingMorningLabel =>
      'Morning greeting threshold (earliest trigger)';

  @override
  String get onboardingNightLabel => 'Evening summary (start time)';

  @override
  String get onboardingScheduleTitle => 'Set time blocks';

  @override
  String get onboardingScheduleHint =>
      'The assistant avoids these blocks when scheduling (unless you specify otherwise)';

  @override
  String get onboardingSleepPeriod => 'Sleep';

  @override
  String get onboardingWorkPeriod => 'Work';

  @override
  String get onboardingPeriodStart => 'Start';

  @override
  String get onboardingPeriodEnd => 'End';

  @override
  String get onboardingCalendarTitle => 'Enable calendar sync';

  @override
  String get onboardingCalendarHint =>
      'Tasks are synced to your calendar automatically each day when you open the app';

  @override
  String get onboardingCalendarPermTitle => 'Calendar write permission';

  @override
  String get onboardingCalendarPermHint =>
      'Only used to add today\'s tasks — your other calendar content is not read';

  @override
  String get onboardingCalendarGranted => 'Authorized ✓';

  @override
  String get onboardingCalendarGrant => 'Authorize calendar access';

  @override
  String get onboardingReminderHint =>
      'You\'ll get a notification when a task starts, showing just the title';

  @override
  String get onboardingReminderEnabled => 'Enabled ✓';

  @override
  String get onboardingReminderEnable => 'Enable task reminders';

  @override
  String get onboardingNext => 'Next';

  @override
  String get onboardingFinish => 'Finish setup';

  @override
  String get onboardingSkipHint => 'You can turn this on later in the Me page';

  @override
  String get assistantAvatarSuit1 => 'Bob with glasses';

  @override
  String get assistantAvatarSuit2 => 'Straight hair';

  @override
  String get assistantAvatarSuit3 => 'Hair bun';

  @override
  String get assistantAvatarSuit4 => 'Mid-length hair';

  @override
  String get assistantAvatarSuit5 => 'Man with glasses';

  @override
  String get assistantAvatarSuit6 => 'Man, short hair';

  @override
  String get assistantAvatarSuit7 => 'Man, wavy hair';

  @override
  String get assistantAvatarSuit8 => 'Long curly hair';

  @override
  String get assistantAvatarLine1 => 'Line art, round glasses';

  @override
  String get assistantAvatarLine2 => 'Line art, clean';

  @override
  String get assistantAvatarLine3 => 'Line art, glasses';

  @override
  String get assistantAvatarLine4 => 'Line art, soft';

  @override
  String get assistantAvatarNeutral1 => 'Neutral, layered hair';

  @override
  String get assistantAvatarNeutral2 => 'Neutral, round glasses';

  @override
  String get assistantAvatarNeutral3 => 'Neutral, dark frames';

  @override
  String get assistantAvatarBrand => 'Sparkle bubble';

  @override
  String get assistantAvatarIconBriefcase => 'Briefcase';

  @override
  String get assistantAvatarIconClock => 'Clock';

  @override
  String get assistantAvatarIconPen => 'Pen';

  @override
  String get assistantAvatarIconLaptop => 'Laptop';

  @override
  String get userAvatarOwner1 => 'Short hair';

  @override
  String get userAvatarOwner2 => 'Curly hair, round glasses';

  @override
  String get userAvatarOwner3 => 'Bob with bangs';

  @override
  String get userAvatarOwner4 => 'Silver hair, dark frames';

  @override
  String get userAvatarOwner5 => 'Navy blazer';

  @override
  String get userAvatarOwner6 => 'Grey blazer, glasses';

  @override
  String get userAvatarOwner7 => 'Long hair, light blazer';

  @override
  String get userAvatarOwner8 => 'Collared sweater';

  @override
  String get userAvatarOwner9 => 'Sunglasses';

  @override
  String get userAvatarOwner10 => 'Bob with sunglasses';

  @override
  String get userAvatarOwner11 => 'Silver hair, sunglasses';

  @override
  String get userAvatarOwner12 => 'Wayfarer shades';

  @override
  String get avatarPickUser => 'Choose your avatar';

  @override
  String get avatarPickAi => 'Choose the assistant\'s avatar';

  @override
  String get billingPageTitle => 'Top up';

  @override
  String get billingSelectPackage => 'Choose a package';

  @override
  String get billingPackagesFailedRetry =>
      'Couldn\'t load packages. Tap to retry.';

  @override
  String get billingCurrentBalance => 'Current balance';

  @override
  String get billingAlipayIcon => 'A';

  @override
  String get billingPaymentMethod => 'Payment method: Alipay';

  @override
  String get billingPayButton => 'Pay with Alipay';

  @override
  String billingPayButtonWithPackage(String price, int points) {
    return 'Pay with Alipay  ¥$price ($points points)';
  }

  @override
  String billingBalance(int balance) {
    String _temp0 = intl.Intl.pluralLogic(
      balance,
      locale: localeName,
      other: '$balance points',
      one: '$balance point',
    );
    return '$_temp0';
  }

  @override
  String billingEstimatedReplies(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count AI replies',
      one: '$count AI reply',
    );
    return '≈ $_temp0';
  }

  @override
  String get billingRecordsTitle => 'Top-up history';

  @override
  String get billingRecordsSubtitle => 'Last 10';

  @override
  String get billingRecordsFailedRetry =>
      'Couldn\'t load history. Tap to retry.';

  @override
  String get billingRecordsEmpty => 'No top-up history yet';

  @override
  String billingRecordLine(String amount, int points) {
    return '¥$amount · $points points';
  }

  @override
  String get billingStatusPaid => 'Paid';

  @override
  String get billingStatusRefunding => 'Refunding';

  @override
  String get billingStatusRefunded => 'Refunded';

  @override
  String get billingBlockUsed =>
      'Points have been used, so this can\'t be refunded';

  @override
  String get billingRefundExpired =>
      'More than two months have passed, so this can\'t be refunded';

  @override
  String get billingBlockUnsupportedChannel =>
      'This order doesn\'t support refunds';

  @override
  String get billingBlockDefault => 'This can\'t be refunded right now';

  @override
  String get billingExplanationTitle => 'How billing works';

  @override
  String get billingExplainPoint1 =>
      'Points are deducted for each AI reply based on content';

  @override
  String get billingExplainPoint2 => 'Points never expire';

  @override
  String get billingExplainPoint3 => 'New users get 50 free points on sign-up';

  @override
  String get billingRefundRulesTitle => 'Refund policy';

  @override
  String get billingConfirmingPayment => 'Confirming payment…';

  @override
  String get billingConfirmingHint =>
      'This takes up to a minute. Don\'t leave the app.';

  @override
  String billingAdded(int points) {
    return 'Points added: +$points';
  }

  @override
  String billingTopUpSuccess(int points) {
    return 'Top-up successful: +$points points';
  }

  @override
  String get billingPaymentCancelled => 'Payment cancelled';

  @override
  String get billingPaymentFailed =>
      'Payment didn\'t go through. Please try again.';

  @override
  String get billingAlipayNotInstalled =>
      'Alipay isn\'t installed. Install it first to top up.';

  @override
  String get billingPaymentPending =>
      'Payment is still being confirmed. If you paid, points will arrive once confirmed.';

  @override
  String get billingNotAvailable => 'Not available yet';

  @override
  String billingRefundDone(String amount) {
    return 'Refund successful: ¥$amount will go back to your Alipay account';
  }

  @override
  String get billingRefundPending =>
      'Refund is being processed. The record will update when it\'s done.';

  @override
  String get billingRefundFailed => 'Refund failed. Please try again later.';

  @override
  String get billingApplyRefund => 'Request refund';

  @override
  String get billingConfirmRefund => 'Confirm refund';

  @override
  String billingRefundConfirmAmount(String amount) {
    return 'Refund ¥$amount. The money goes back to your original Alipay account.';
  }

  @override
  String billingRefundConfirmDeduct(int points) {
    return '$points points from this order will be deducted and can\'t be restored after the refund.';
  }

  @override
  String get billingLabelRecommended => 'Best pick';

  @override
  String get billingLabelBestValue => 'Best value';

  @override
  String get billingDefaultPackage => 'Top-up';

  @override
  String billingPackagePoints(int points) {
    String _temp0 = intl.Intl.pluralLogic(
      points,
      locale: localeName,
      other: '$points points',
      one: '$points point',
    );
    return '$_temp0';
  }

  @override
  String get billingOrderFailed =>
      'Couldn\'t place the order. Please try again later.';

  @override
  String get billingTopUpFailed => 'Top-up failed. Please try again later.';

  @override
  String get refundRule1 =>
      'A full refund is only possible within two months of payment, and only if none of the points from this top-up have been used.';

  @override
  String get refundRule2 =>
      'The refund equals the amount actually paid for the order and goes back to your original Alipay account.';

  @override
  String get refundRule3 =>
      'Bonus points are not refundable and don\'t count toward the refund amount.';

  @override
  String get refundRule4 =>
      'Bonus points are used first, then purchased points from earliest to latest top-up.';

  @override
  String get pluginsTitle => 'Plugins';

  @override
  String get pluginsEmpty => 'No plugins installed yet';

  @override
  String get pluginsAll => 'All plugins';

  @override
  String get pluginsManage => 'Manage plugins';

  @override
  String get pluginsInstalledTitle => 'Installed plugins';

  @override
  String pluginsInstalledCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count plugins',
      one: '$count plugin',
    );
    return '$_temp0';
  }

  @override
  String get pluginInstall => 'Install';

  @override
  String get pluginInstalled => 'Installed';

  @override
  String get pluginOpen => 'Open';

  @override
  String get pluginStartPractice => 'Start practicing';

  @override
  String get pluginUninstall => 'Uninstall';

  @override
  String pluginUninstallTitle(String name) {
    return 'Uninstall $name';
  }

  @override
  String get pluginUninstallConfirm =>
      'Uninstalling deletes the data this plugin saved for you.';

  @override
  String get pluginUninstallConfirmPlan =>
      'Uninstalling won\'t delete tasks already scheduled. The goal will keep being scheduled as a regular goal.';

  @override
  String get pluginNeedsAccount => 'Requires connecting an account';

  @override
  String get pluginKindPlan => 'Plan';

  @override
  String get pluginDataLocation => 'Where your data is stored';

  @override
  String get pluginWillDo => 'What it does';

  @override
  String get pluginCannotDo => 'What it can\'t access';

  @override
  String get pluginDailyCardLabel => 'Daily card';

  @override
  String get pluginOpenPlugin => 'Open plugin';

  @override
  String get pluginChartEmpty => 'Nothing saved';

  @override
  String get pluginChartDone => 'Done';

  @override
  String get pluginChartNotDone => 'Not done';

  @override
  String get linkOpenFailed => 'Couldn\'t open this link';

  @override
  String pluginConnect(String service) {
    return 'Agree and connect $service';
  }

  @override
  String pluginConnected(String service) {
    return 'Connected to $service';
  }

  @override
  String get pluginKeyHowTo => 'How to get your key';

  @override
  String pluginKeyOpenPage(String service) {
    return 'Open the $service page to get your key';
  }

  @override
  String get pluginKeyHint =>
      'Enter the key only on this page — never send it in chat. It is stored encrypted and deleted when you disconnect.';

  @override
  String get pluginKeyRefreshFailed =>
      'Your key was saved, but the status could not be refreshed. Please reopen this page later.';

  @override
  String get pluginDisconnect => 'Disconnect';

  @override
  String pluginDisconnectConfirm(String service) {
    return 'After disconnecting, the assistant can no longer read or write in your $service. Content already saved there will not be deleted. To revoke access completely, do it in $service.';
  }

  @override
  String pluginNeedsReauthWarning(String service) {
    return 'Authorization expired, reconnect $service';
  }

  @override
  String get pluginStatusConnected => 'Connected';

  @override
  String get pluginStatusNotConnected => 'Not connected';

  @override
  String get pluginStatusNeedsReauth => 'Reconnect required';

  @override
  String get pluginBuilderNew => 'New plugin';

  @override
  String get pluginTagMine => 'Mine';

  @override
  String get pluginTagNeedsFix => 'Needs editing';

  @override
  String get pluginEdit => 'Edit';

  @override
  String get pluginDelete => 'Delete';

  @override
  String get pluginDeleteConfirm =>
      'Deleting removes this plugin and everything it recorded.';

  @override
  String get pluginDeletePlanNote =>
      'Practice already in your schedule stays, and no more will be added. To clear it, just tell your secretary.';

  @override
  String get pluginBuilderTitleNew => 'New plugin';

  @override
  String get pluginBuilderTitleEdit => 'Edit plugin';

  @override
  String get pluginBuilderPrev => 'Back';

  @override
  String get pluginBuilderNext => 'Next';

  @override
  String get pluginBuilderSave => 'Save';

  @override
  String get pluginBuilderSaving => 'Saving…';

  @override
  String get pluginBuilderPurposeTitle => 'What should it do for you?';

  @override
  String get pluginBuilderFirstStep => 'Step 1';

  @override
  String get pluginBuilderResultTitle => 'This is how it will look';

  @override
  String get pluginBuilderMore => 'More settings';

  @override
  String get pluginBuilderPartBasics => 'Name and icon';

  @override
  String get pluginBuilderPartSaves => 'What it saves';

  @override
  String get pluginBuilderSavesYes => 'Saves things';

  @override
  String get pluginBuilderSavesNo => 'Saves nothing';

  @override
  String get pluginBuilderUsesSaves => 'This uses saved records';

  @override
  String get pluginBuilderPartDoes => 'What your secretary does';

  @override
  String get pluginBuilderDoesSave => 'Save a record';

  @override
  String get pluginBuilderDoesRecent => 'Show me recent records';

  @override
  String get pluginBuilderDoesWrite => 'Write what I want';

  @override
  String get pluginBuilderDoesPlan => 'Turn it into tasks';

  @override
  String pluginBuilderAddDoes(int max) {
    return '+ Add another (up to $max)';
  }

  @override
  String pluginBuilderWithRecent(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: '$days days',
      one: '1 day',
    );
    return 'Include what I saved in the last $_temp0';
  }

  @override
  String get pluginBuilderSayHint => 'What you\'ll say';

  @override
  String get pluginBuilderWithStored => 'Include everything saved so far';

  @override
  String get pluginBuilderPartDaily => 'A card every day';

  @override
  String get pluginBuilderCardNone => 'None';

  @override
  String get pluginBuilderCardSummary =>
      'Yesterday\'s and this week\'s numbers';

  @override
  String get pluginBuilderCardOwn => 'Lines I wrote';

  @override
  String get pluginBuilderCardAi => 'AI writes it daily';

  @override
  String get pluginBuilderPartPage => 'What you see when you open it';

  @override
  String get pluginBuilderSeeSaved => 'What I saved';

  @override
  String get pluginBuilderSeeLines => 'The lines I wrote';

  @override
  String get pluginBuilderSeeText => 'A short text';

  @override
  String get pluginBuilderSeeIntro => 'Just the intro';

  @override
  String get pluginBuilderPageTextHint => 'A note to yourself';

  @override
  String get pluginBuilderFix => 'Fix it';

  @override
  String get pluginBuilderSceneChat => 'In everyday chat';

  @override
  String get pluginBuilderSceneStore => 'When something comes to mind';

  @override
  String get pluginBuilderSceneDaily =>
      'The first time you open the chat each day';

  @override
  String get pluginBuilderSceneDailyNote =>
      'If you don\'t see it today, it starts tomorrow';

  @override
  String get pluginBuilderScenePageLog => 'When you want to look back';

  @override
  String get pluginBuilderScenePageInbox =>
      'When you want to see what\'s not planned yet';

  @override
  String get pluginBuilderScenePageLines => 'When you want to see every line';

  @override
  String get pluginBuilderScenePageOther => 'When you open it';

  @override
  String pluginBuilderScenePageNote(String name) {
    return 'Tap the button at the top left of the chat, then \"$name\"';
  }

  @override
  String get pluginBuilderSceneOrganize => 'When you want to plan';

  @override
  String pluginBuilderAlsoAsk(String text) {
    return 'You can also ask \"$text\"';
  }

  @override
  String pluginBuilderSayWith(String say, String material) {
    return '$say: $material';
  }

  @override
  String get pluginBuilderDone => 'Done';

  @override
  String get pluginBuilderExamplesHint => 'Pick one and tweak it';

  @override
  String get pluginBuilderReady => 'Icon, color and intro are set';

  @override
  String get pluginBuilderChange => 'Edit';

  @override
  String get pluginBuilderCollapse => 'Hide';

  @override
  String get pluginBuilderFieldsTitle => 'What to save each time';

  @override
  String get pluginBuilderFieldHint => 'e.g. Reps';

  @override
  String get pluginBuilderFieldHintText => 'e.g. Thoughts';

  @override
  String get pluginBuilderFieldHintBoolean => 'e.g. Worked out';

  @override
  String get pluginBuilderFieldHintChoice => 'e.g. Spent on';

  @override
  String get pluginBuilderUnitHint => 'Unit, optional';

  @override
  String get pluginBuilderOptionsHint => 'Options, separated by commas';

  @override
  String get pluginBuilderAggSum => 'Add up';

  @override
  String get pluginBuilderAggLatest => 'Latest only';

  @override
  String pluginBuilderAddItem(int max) {
    return '+ Save another (up to $max)';
  }

  @override
  String get pluginBuilderTalkTitle => 'How will you tell your secretary?';

  @override
  String get pluginBuilderSaySave => 'When you save';

  @override
  String get pluginBuilderSayAsk => 'When you ask';

  @override
  String get pluginBuilderTalkHint =>
      'Already written for you. Change it to how you\'d say it; similar phrases work too';

  @override
  String get pluginBuilderTalkOld =>
      'What you set before still works. Write what you\'d say and it will go by that instead';

  @override
  String get pluginBuilderSayStore => 'When something comes to mind, say';

  @override
  String get pluginBuilderSayPlan => 'When you want to plan, say';

  @override
  String get pluginBuilderInboxHint =>
      'All written for you. If you\'re happy with it, just tap Next';

  @override
  String get pluginBuilderGlanceTitle => 'Want a look every day?';

  @override
  String get pluginBuilderGlance =>
      'When I first open the chat each day, tell me yesterday\'s and this week\'s numbers';

  @override
  String get pluginBuilderSourceTitle =>
      'Where does each day\'s line come from?';

  @override
  String get pluginBuilderSourceOwn => 'I\'ll write them';

  @override
  String get pluginBuilderSourceOwnHint =>
      'One a day, starting over when they run out. Free';

  @override
  String get pluginBuilderSourceAi => 'AI writes a new one each day';

  @override
  String get pluginBuilderSourceAiHint =>
      'Say what you want and it writes a fresh one daily. About 1 point a day';

  @override
  String get pluginBuilderLinesTitle => 'Write your lines';

  @override
  String get pluginBuilderLinesHint => 'One per line';

  @override
  String pluginBuilderLinesCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count lines, enough for $count days',
      one: '1 line, enough for 1 day',
    );
    return 'One per line. $_temp0';
  }

  @override
  String get pluginBuilderOrderTitle => 'In what order';

  @override
  String get pluginBuilderOrderShuffled => 'Shuffled';

  @override
  String get pluginBuilderRequestTitle => 'What should it write?';

  @override
  String get pluginBuilderRequestHint =>
      'e.g. One line to cheer up office workers, under 20 words';

  @override
  String pluginBuilderRequestDailyNote(int count, int max) {
    return '$count/$max. It follows this every day and never repeats the last few days';
  }

  @override
  String get pluginBuilderRequestLabel => 'What you want';

  @override
  String pluginBuilderRequestNote(int count, int max) {
    return '$count/$max. Every time it writes, it follows this';
  }

  @override
  String get pluginBuilderTryTitle => 'Try it first? (optional)';

  @override
  String get pluginBuilderTry => 'Try it (about 1 point)';

  @override
  String get pluginBuilderTrying => 'Writing…';

  @override
  String get pluginBuilderTryAgain =>
      'Not happy with it? Go back, change what you want and try again';

  @override
  String get pluginBuilderTryAgainHere =>
      'Not happy with it? Change what you want and try again';

  @override
  String get pluginBuilderMaterialHint =>
      'Give it something to work with, like what you did this week';

  @override
  String get pluginBuilderCantCreate => 'You can\'t create plugins yet';

  @override
  String pluginBuilderFull(int max) {
    return 'You can have at most $max plugins of your own. Delete one first';
  }

  @override
  String pluginBuilderMissing(String items) {
    return 'Still needed: $items';
  }

  @override
  String get pluginBuilderNeedName => 'a name';

  @override
  String get pluginBuilderNeedGlyph => 'the letters on the icon';

  @override
  String get pluginBuilderNeedIntro => 'a one-line intro';

  @override
  String get pluginBuilderNeedFields => 'what to save each time';

  @override
  String get pluginBuilderNeedSaves =>
      'turn on \"Saves things\", or remove what needs it';

  @override
  String get pluginBuilderNeedOptions => 'the options';

  @override
  String get pluginBuilderNeedTalk => 'what you\'ll say';

  @override
  String get pluginBuilderNeedRequest => 'what you want it to write';

  @override
  String get pluginBuilderNeedLines => 'at least one line';

  @override
  String get pluginBuilderNeedPageText => 'the text to show';

  @override
  String get pluginBuilderNeedAnything => 'at least one thing for it to do';

  @override
  String get pluginBuilderDuplicate => 'This name is used twice';

  @override
  String pluginBuilderTooManyItems(int max) {
    return 'You can save at most $max things each time';
  }

  @override
  String pluginBuilderTooManyDoes(int max) {
    return 'Your secretary can do at most $max things with it';
  }

  @override
  String get pluginBuilderWhenTooLong =>
      'One \"when to use it\" from before is too long. Change what you\'ll say and it will be rewritten';

  @override
  String get pluginBuilderTooFewOptions => 'Write at least two options';

  @override
  String get pluginBuilderOptionDuplicate => 'Two options are the same';

  @override
  String get pluginBuilderOptionLocked =>
      'It already has records: you can add options, but not change or remove them';

  @override
  String pluginBuilderLineTooLong(int n, int max) {
    return 'Line $n is too long: $max characters at most';
  }

  @override
  String get pluginBuilderPageNeedsLines =>
      'You can only see your lines here when the daily card uses them';

  @override
  String pluginBuilderAutoIntroLog(String item) {
    return 'Say it and your $item is saved';
  }

  @override
  String get pluginBuilderAutoIntroLogEmpty => 'Say it and it\'s saved';

  @override
  String get pluginBuilderAutoIntroDaily => 'One for you every day';

  @override
  String get pluginBuilderAutoIntroDailyAi => 'Written by AI every day';

  @override
  String get pluginBuilderAutoIntroWrite => 'Writes it your way, ready to use';

  @override
  String get pluginBuilderAutoIntroInbox => 'Save it now, plan it later';

  @override
  String pluginBuilderAutoSayText(String item) {
    return 'Log $item';
  }

  @override
  String pluginBuilderAutoSayNumber(String item, String unit) {
    return 'Log $item: 10 $unit';
  }

  @override
  String pluginBuilderAutoSayBoolean(String item) {
    return 'Log it: $item';
  }

  @override
  String pluginBuilderAutoSayChoice(String item, String option) {
    return 'Log $item: $option';
  }

  @override
  String pluginBuilderAutoAsk(String name) {
    return 'How\'s $name lately?';
  }

  @override
  String get pluginBuilderName => 'Name';

  @override
  String get pluginBuilderIntro => 'One-line intro';

  @override
  String get pluginBuilderGlyph => 'Letters on the icon';

  @override
  String get pluginBuilderColor => 'Color';

  @override
  String pluginBuilderColorN(int n) {
    return 'Color $n';
  }

  @override
  String pluginBuilderTooLong(int max) {
    return 'At most $max characters';
  }

  @override
  String get pluginBuilderFieldText => 'Text';

  @override
  String get pluginBuilderFieldNumber => 'Number';

  @override
  String get pluginBuilderFieldBoolean => 'Yes/No';

  @override
  String get pluginBuilderFieldChoice => 'Choice';

  @override
  String get pluginBuilderPoolOrderSequential => 'In order';

  @override
  String pluginBuilderTooManyOptions(int max) {
    return 'At most $max options';
  }

  @override
  String pluginBuilderOptionTooLong(int max) {
    return 'Each option: at most $max characters';
  }

  @override
  String pluginBuilderTooManyPool(int max) {
    return 'At most $max entries';
  }

  @override
  String get pluginAskTitle => 'Reminder';

  @override
  String get pluginAskHint => 'Just reply here';

  @override
  String get pluginAskGone =>
      'This reminder is gone. The plugin may have been removed or changed.';

  @override
  String get pluginBuilderNeedRemindTime => 'a time';

  @override
  String get pluginBuilderNeedRemindDay => 'which days';

  @override
  String get pluginBuilderNeedRemindText => 'what it should say';

  @override
  String pluginBuilderTooManyTimes(int max) {
    return 'At most $max times';
  }

  @override
  String get pluginBuilderAutoIntroRemind => 'A nudge at the time you pick';

  @override
  String pluginBuilderAutoRemindNumber(String item) {
    return '$item today?';
  }

  @override
  String pluginBuilderAutoRemindBoolean(String item) {
    return '$item today?';
  }

  @override
  String pluginBuilderAutoRemind(String name) {
    return 'Time for $name. One line is enough';
  }

  @override
  String get pluginBuilderRemindTitle => 'Want a reminder?';

  @override
  String get pluginBuilderRemindSave => 'Remind me to log it';

  @override
  String get pluginBuilderRemindLater =>
      'Leave it off if you like. You can add it later';

  @override
  String get pluginBuilderRemindTimes => 'When';

  @override
  String get pluginBuilderRemindAddTime => '+ Add a time';

  @override
  String get pluginBuilderRemindDays => 'Which days';

  @override
  String get pluginBuilderRemindEveryDay => 'Every day';

  @override
  String get pluginBuilderRemindWorkdays => 'Weekdays';

  @override
  String get pluginBuilderRemindCustom => 'Pick days';

  @override
  String get pluginBuilderRemindDayNames => 'Mon Tue Wed Thu Fri Sat Sun';

  @override
  String get pluginBuilderRemindText => 'What it says';

  @override
  String get pluginBuilderRemindPreview => 'What you will see on your phone';

  @override
  String get pluginBuilderRemindNow => 'now';

  @override
  String get pluginBuilderRemindCaution =>
      'Some phones block reminders to save power. Don\'t rely on this for anything you can\'t miss, like medicine';

  @override
  String get pluginReminderNoAccess =>
      'Notifications are off, so this phone won\'t remind you';

  @override
  String get pluginReminderAllow => 'Turn on';

  @override
  String get pluginReminderTestAccount =>
      'Test accounts don\'t send notifications';

  @override
  String get pluginBuilderRemindTimeTitle => 'When should it nudge you?';

  @override
  String get pluginBuilderPartRemind => 'Reminder';

  @override
  String get pluginBuilderRemindMe => 'Remind me';

  @override
  String get pluginBuilderSceneRemind => 'When it reminds you';

  @override
  String get pluginBuilderSceneRemindNote => 'Open it and just reply';

  @override
  String get pluginBuilderPlanTitle => 'What do you want to practice?';

  @override
  String get pluginBuilderPlanHint =>
      'What to practice, where you are now, how often you can';

  @override
  String get pluginBuilderPlanDraft => 'Draft a plan with AI (about 1 point)';

  @override
  String get pluginBuilderPlanDrafting => 'Drafting, this takes a moment…';

  @override
  String get pluginBuilderPlanRedraft =>
      'Draft again (about 1 point), replaces this plan';

  @override
  String get pluginBuilderPlanOwn => 'Or write it yourself';

  @override
  String get pluginBuilderNeedPlan => 'draft a plan, or write your own';

  @override
  String get pluginBuilderPlanLook => 'Look over the plan';

  @override
  String pluginBuilderPlanWeeks(int from, int to) {
    return 'Weeks $from–$to';
  }

  @override
  String pluginBuilderPlanWeek(int from) {
    return 'Week $from';
  }

  @override
  String pluginBuilderPlanPractice(String title, String times, int minutes) {
    return '$title, $times× a week, $minutes min';
  }

  @override
  String pluginBuilderPlanGoal(String text) {
    return 'Goal: $text';
  }

  @override
  String get pluginBuilderPlanStageName => 'Name of this part';

  @override
  String get pluginBuilderPlanStageWeeks => 'How many weeks';

  @override
  String pluginBuilderPlanWeekCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count weeks',
      one: '$count week',
    );
    return '$_temp0';
  }

  @override
  String get pluginBuilderPlanWhat => 'What to do';

  @override
  String pluginBuilderPlanTimes(int count) {
    return '$count× a week';
  }

  @override
  String pluginBuilderPlanMinutes(int count) {
    return '$count min';
  }

  @override
  String get pluginBuilderPlanHow => 'How (optional)';

  @override
  String get pluginBuilderPlanOutcome => 'What you\'ll be able to do';

  @override
  String pluginBuilderPlanAddPractice(int max) {
    return '+ Add an exercise (up to $max)';
  }

  @override
  String pluginBuilderPlanAddStage(int max) {
    return '+ Add a part (up to $max)';
  }

  @override
  String get pluginBuilderPlanRemoveStage => 'Remove this part';

  @override
  String get pluginBuilderPlanDraftNote =>
      'This is a draft by AI, so make it fit you. Go at your own pace, and check with a doctor if you\'re injured';

  @override
  String get pluginBuilderPlanOwnNote =>
      'Go at your own pace, and check with a doctor if you\'re injured';

  @override
  String pluginBuilderPlanEditNote(String name) {
    return 'Practice already scheduled stays the same; new weeks use the new plan. Keep parts you\'ve finished, or later ones move up. To switch now, tell your secretary \"Reschedule $name\"';
  }

  @override
  String get pluginBuilderPlanStart => 'To start, say';

  @override
  String pluginBuilderAutoPlanStart(String name) {
    return 'Start $name';
  }

  @override
  String pluginBuilderAutoPlanStartShort(String name) {
    return 'Start $name';
  }

  @override
  String pluginBuilderAutoIntroPlan(int weeks, String times) {
    String _temp0 = intl.Intl.pluralLogic(
      weeks,
      locale: localeName,
      other: '$weeks weeks',
      one: '$weeks week',
    );
    return '$_temp0, $times× a week';
  }

  @override
  String get pluginBuilderNeedPlanStageName => 'a name for this part';

  @override
  String get pluginBuilderNeedPlanPractice => 'what to do';

  @override
  String get pluginBuilderNeedPlanOutcome => 'what you\'ll be able to do';

  @override
  String pluginBuilderPlanTooOften(int max) {
    return 'Up to $max times a week';
  }

  @override
  String pluginBuilderPlanTooLong(int max) {
    return 'Up to $max weeks in total';
  }

  @override
  String get pluginBuilderScenePlan => 'When you want to start';

  @override
  String get pluginBuilderScenePlanNote =>
      'Nothing is scheduled until you agree. Later weeks are added every night';

  @override
  String get pluginBuilderPartPlan => 'Practice plan';

  @override
  String get pluginBuilderPlanAdd => '+ Add a practice plan';

  @override
  String get pluginBuilderPlanRemove => 'Remove this plan';

  @override
  String get pluginReminderOnThisPhone => 'Remind me on this phone';

  @override
  String get pluginReminderFull =>
      'This phone\'s reminders are full, so this one won\'t ring. Remove some others to make room';

  @override
  String get pluginMarketTabMine => 'My plugins';

  @override
  String get pluginMarketTabMarket => 'Market';

  @override
  String get pluginMarketSearch => 'Search name, description or author';

  @override
  String get pluginMarketEmpty => 'Nothing in the market yet';

  @override
  String get pluginMarketNoMatches => 'No matches';

  @override
  String pluginMarketAuthor(String name) {
    return 'By $name';
  }

  @override
  String get pluginMarketReview => 'Review';

  @override
  String pluginMarketReviewSubtitle(int pending, int reports) {
    return '$pending to review · $reports reports';
  }

  @override
  String get pluginMarketSectionTitle => 'Plugin market';

  @override
  String get pluginMarketStatusNone => 'Not listed';

  @override
  String get pluginMarketStatusInReview => 'In review';

  @override
  String get pluginMarketStatusListed => 'Listed';

  @override
  String get pluginMarketStatusListedNewVersion =>
      'Listed, new version in review';

  @override
  String get pluginMarketStatusDelisted => 'Unlisted';

  @override
  String pluginMarketStatusBlocked(String reason) {
    return 'Removed by reviewer: $reason';
  }

  @override
  String pluginMarketRejectReason(String reason) {
    return 'Not approved: $reason';
  }

  @override
  String get pluginMarketSubmit => 'Submit to market';

  @override
  String get pluginMarketSubmitNewVersion => 'Submit new version';

  @override
  String get pluginMarketWithdraw => 'Withdraw';

  @override
  String get pluginMarketUnlist => 'Unlist';

  @override
  String get pluginMarketAuthorNameLabel => 'Author name (public)';

  @override
  String get pluginMarketSubmitHint =>
      'Once approved, others can see all the text in this plugin. Don\'t include personal information.';

  @override
  String get pluginMarketSubmitButton => 'Submit';

  @override
  String get pluginMarketUnlistConfirm =>
      'It will leave the market. People who installed it can keep using it.';

  @override
  String get pluginMarketDelisted => 'No longer listed. It won\'t be updated';

  @override
  String pluginMarketBlocked(String reason) {
    return 'Removed and disabled: $reason';
  }

  @override
  String get pluginMarketBlockedNoReason => 'Removed and disabled';

  @override
  String get pluginMarketReport => 'Report a problem';

  @override
  String get pluginMarketReportHint =>
      'What\'s wrong? Only reviewers can see this';

  @override
  String get pluginMarketReported => 'Received';

  @override
  String get pluginMarketDeleteNote =>
      'It will also leave the market. People who installed it can keep using it.';

  @override
  String get reviewTitle => 'Goals & review';

  @override
  String get reviewPreviousMonth => 'Previous month';

  @override
  String get reviewNextMonth => 'Next month';

  @override
  String get reviewSoFar => 'So far this month';

  @override
  String reviewTotal(int planned, int done) {
    return '$planned planned, $done checked off';
  }

  @override
  String reviewPercent(int percent) {
    return '$percent%';
  }

  @override
  String get reviewHintNow =>
      'Tasks you haven\'t checked off today don\'t count yet. If you did something but forgot to check it off, do it in the calendar and these numbers will update.';

  @override
  String get reviewHintPast =>
      'If you did something but forgot to check it off, do it in the calendar and these numbers will update.';

  @override
  String get reviewPeriodsTitle => 'When you get things done';

  @override
  String get reviewMorning => 'Morning';

  @override
  String get reviewMorningHours => 'before 12:00';

  @override
  String get reviewAfternoon => 'Afternoon';

  @override
  String get reviewAfternoonHours => '12:00 to 18:00';

  @override
  String get reviewEvening => 'Evening';

  @override
  String get reviewEveningHours => 'after 18:00';

  @override
  String get reviewUntimed => 'No set time';

  @override
  String reviewCount(int done, int planned) {
    return '$done / $planned';
  }

  @override
  String reviewPeriodSpoken(String period, int planned, int done, int percent) {
    return '$period: $planned planned, $done checked off, $percent%';
  }

  @override
  String reviewPeriodWithHours(String period, String hours) {
    return '$period ($hours)';
  }

  @override
  String get reviewPostponedTitle => 'Postponed the most';

  @override
  String reviewPostponedLine(String date, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count times',
      one: '$count time',
    );
    return 'Set for $date · postponed $_temp0';
  }

  @override
  String reviewPostponedLineDone(String date, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count times',
      one: '$count time',
    );
    return 'Set for $date · postponed $_temp0 · checked off';
  }

  @override
  String get reviewEmpty => 'Nothing to review this month';

  @override
  String get reviewEmptyHint =>
      'Tasks count once their day has passed or once you check them off';

  @override
  String reviewGoalsTitle(int achieved, int total) {
    return 'Goals this month · $achieved of $total achieved';
  }

  @override
  String get reviewGoalsTitleNone => 'Goals this month';

  @override
  String get reviewGoalsHint =>
      'No goals due this month yet. Tell your secretary one below, such as \"finish 2 books by the end of the month\", and check here whether you made it.';

  @override
  String get reviewGoalYear => 'Year goal';

  @override
  String get reviewGoalMonth => 'Month goal';

  @override
  String get reviewGoalWeek => 'Week goal';

  @override
  String reviewGoalLine(String level, String date) {
    return '$level · due $date';
  }

  @override
  String reviewGoalLineNote(String level, String date, String note) {
    return '$level · due $date · $note';
  }

  @override
  String get reviewGoalAchieved => 'Achieved';

  @override
  String get reviewGoalMissed => 'Missed';

  @override
  String get reviewGoalUnconfirmed => 'Not confirmed';

  @override
  String get reviewGoalOngoing => 'In progress';

  @override
  String reviewGoalsUnconfirmed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count goals need your answer: mark them',
      one: '$count goal needs your answer: mark it',
    );
    return '$_temp0 Achieved or Missed.';
  }

  @override
  String reviewGoalsMore(int count) {
    return '$count more not listed';
  }

  @override
  String get reviewAdviceTitle => 'Advice from your secretary';

  @override
  String get reviewAdviceIntro =>
      'Looks at this month\'s numbers and goals, then suggests how to plan next month.';

  @override
  String get reviewAdviceWrite => 'Write some advice';

  @override
  String get reviewAdviceWriting => 'Writing…';

  @override
  String get reviewAdviceCost =>
      'Usually costs 1 point each time. It\'s saved, so opening it again is free.';

  @override
  String get reviewAdviceOutdated =>
      'The numbers have changed since this was written. You can rewrite it.';

  @override
  String get reviewAdviceRewrite => 'Rewrite';

  @override
  String get settingsSectionPlan => 'Schedule';

  @override
  String get settingsReviewHint => 'Your goals and what you finished';

  @override
  String get remoteEntry => 'Connect an external service';

  @override
  String get remoteEntryHint =>
      'Use a ready-made MCP service by entering its address';

  @override
  String get remoteIntro =>
      'Its code runs on their server and we haven\'t reviewed it. Your key is only used with this address.';

  @override
  String get remoteUrl => 'Service address';

  @override
  String get remoteAuthNone => 'No key';

  @override
  String get remoteAuthBearer => 'Bearer key';

  @override
  String get remoteAuthHeader => 'Custom header';

  @override
  String get remoteHeader => 'Header name';

  @override
  String get remoteKey => 'Key';

  @override
  String get remoteList => 'List tools';

  @override
  String get remoteListing => 'Connecting…';

  @override
  String get remoteNoTools => 'This service has no usable tools';

  @override
  String get remotePick => 'Pick tools (up to 5)';

  @override
  String get remoteReadOnly => 'Read only';

  @override
  String get remoteWrites => 'Changes their data';

  @override
  String get remoteName => 'Name';

  @override
  String get remoteGlyph => 'Icon letters';

  @override
  String get remoteTry => 'Try it';

  @override
  String get remoteTryHint => 'Really calls the service and uses points';

  @override
  String get remoteTrying => 'Trying…';

  @override
  String get remoteSave => 'Save';

  @override
  String get remoteNotAllowed => 'You can\'t connect external services yet';

  @override
  String get remoteAuthQuery => 'In the address';

  @override
  String get remoteParam => 'Parameter name (e.g. key, ak)';

  @override
  String get remoteUrlQuery =>
      'Remove everything after “?”, put the key in the key box and choose “In the address”';

  @override
  String get remoteUnmarked => 'Unmarked, treated as changing data';

  @override
  String get remoteMark =>
      'This one only reads (if wrong, your secretary may change their data without being asked)';

  @override
  String get reviewViewWeek => 'Week';

  @override
  String get reviewViewMonth => 'Month';

  @override
  String get reviewViewQuarter => 'Quarter';

  @override
  String get reviewViewYear => 'Year';

  @override
  String get reviewPrevWeek => 'Previous week';

  @override
  String get reviewNextWeek => 'Next week';

  @override
  String get reviewPrevQuarter => 'Previous quarter';

  @override
  String get reviewNextQuarter => 'Next quarter';

  @override
  String get reviewPrevYear => 'Previous year';

  @override
  String get reviewNextYear => 'Next year';

  @override
  String get reviewSoFarWeek => 'So far this week';

  @override
  String get reviewSoFarQuarter => 'So far this quarter';

  @override
  String get reviewSoFarYear => 'So far this year';

  @override
  String reviewWeekTitle(String start, String end) {
    return '$start – $end';
  }

  @override
  String reviewQuarterTitle(int year, int quarter) {
    return 'Q$quarter $year';
  }

  @override
  String get reviewEmptyWeek => 'Nothing to review this week';

  @override
  String get reviewEmptyQuarter => 'Nothing to review this quarter';

  @override
  String get reviewEmptyYear => 'Nothing to review this year';

  @override
  String reviewGoalsTitleWeek(int achieved, int total) {
    return 'Goals this week · $achieved of $total achieved';
  }

  @override
  String reviewGoalsTitleQuarter(int achieved, int total) {
    return 'Goals this quarter · $achieved of $total achieved';
  }

  @override
  String reviewGoalsTitleYear(int achieved, int total) {
    return 'Goals this year · $achieved of $total achieved';
  }

  @override
  String get reviewGoalsTitleWeekNone => 'Goals this week';

  @override
  String get reviewGoalsTitleQuarterNone => 'Goals this quarter';

  @override
  String get reviewGoalsTitleYearNone => 'Goals this year';

  @override
  String get reviewGoalsHintWeek =>
      'No goals due this week yet. Tell your secretary one below, such as \"run twice this week\", and check here whether you made it.';

  @override
  String get reviewGoalsHintQuarter =>
      'No goals due this quarter yet. Tell your secretary one below, such as \"get my driving licence this quarter\", and check here whether you made it.';

  @override
  String get reviewGoalsHintYear =>
      'No goals due this year yet. Tell your secretary one below, such as \"read 12 books this year\", and check here whether you made it.';

  @override
  String reviewGoalUpper(String title) {
    return 'Part of “$title” ›';
  }

  @override
  String reviewInsideQuarter(int achieved, int total) {
    return 'Quarterly goals inside · $achieved / $total achieved';
  }

  @override
  String reviewInsideMonth(int achieved, int total) {
    return 'Monthly goals inside · $achieved / $total achieved';
  }

  @override
  String reviewInsideWeek(int achieved, int total) {
    return 'Weekly goals inside · $achieved / $total achieved';
  }

  @override
  String reviewSkippedQuarter(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count more quarterly goals',
      one: '1 more quarterly goal',
    );
    return '$_temp0';
  }

  @override
  String reviewSkippedMonth(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count more monthly goals',
      one: '1 more monthly goal',
    );
    return '$_temp0';
  }

  @override
  String reviewSkippedWeek(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count more weekly goals',
      one: '1 more weekly goal',
    );
    return '$_temp0';
  }

  @override
  String get reviewSkippedShow => 'Show';

  @override
  String get reviewSkippedHide => 'Hide';

  @override
  String get reviewQuarter1 => 'Q1';

  @override
  String get reviewQuarter2 => 'Q2';

  @override
  String get reviewQuarter3 => 'Q3';

  @override
  String get reviewQuarter4 => 'Q4';

  @override
  String reviewChildUntil(String date) {
    return 'By $date';
  }

  @override
  String get reviewStandaloneQuarter => 'Standalone quarterly goals';

  @override
  String get reviewStandaloneMonth => 'Standalone monthly goals';

  @override
  String get reviewStandaloneWeek => 'Standalone weekly goals';

  @override
  String get reviewOverdueTitle => 'Past due, not confirmed';

  @override
  String get reviewLaterTitle => 'Due later';

  @override
  String get reviewGoalQuarter => 'Quarter goal';

  @override
  String get reviewGoalNoSplit => 'Not split into tasks';

  @override
  String get reviewGoalNote => 'Reason (optional)';

  @override
  String reviewGoalDropConfirm(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count practice sessions',
      one: '$count practice session',
    );
    return 'Marking this as Missed also deletes $_temp0 you haven\'t done yet. Continue?';
  }

  @override
  String get reviewAdviceIntroWeek =>
      'Looks at this week\'s numbers and goals, then suggests how to plan next week.';

  @override
  String get reviewAdviceIntroQuarter =>
      'Looks at this quarter\'s numbers and goals, then suggests how to plan next quarter.';

  @override
  String get reviewAdviceIntroYear =>
      'Looks at this year\'s numbers and goals, then suggests how to plan next year.';

  @override
  String get inlineChatHintReviewWeek => 'Tell your secretary about this week…';

  @override
  String get inlineChatHintReviewQuarter =>
      'Tell your secretary about this quarter…';

  @override
  String get inlineChatHintReviewYear => 'Tell your secretary about this year…';

  @override
  String get levelQuarter => 'Quarter';

  @override
  String get taskGoal => 'Goal';

  @override
  String get taskGoalEdit => 'Change';

  @override
  String get taskGoalEmpty => 'Not counted toward any goal yet';

  @override
  String get taskGoalFromIt => 'Broken out of it';

  @override
  String get taskGoalPick => 'Pick goals (up to 10)';

  @override
  String get taskGoalLockedWhy =>
      'This practice session was scheduled from a plan, so the goal that scheduled it can\'t be removed.';

  @override
  String taskGoalTooMany(int count) {
    return 'Up to 10 goals; $count are ticked. Untick some before saving.';
  }

  @override
  String get taskGoalOnlyCovering =>
      'Only goals covering this day are listed. Ask your secretary for others.';

  @override
  String get taskGoalNoneCovering =>
      'No goal covers this day. To link a goal from another period, just tell your secretary.';

  @override
  String taskGoalLinked(int total, int done) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: '$total tasks',
      one: '$total task',
    );
    return '$_temp0 for this goal, $done checked off';
  }

  @override
  String get taskUpper => 'Part of a larger goal';

  @override
  String get taskUpperNone => 'None';

  @override
  String get taskUpperNoOptions => 'No larger goal to choose';

  @override
  String get taskUpperPick => 'Pick a larger goal';

  @override
  String get taskUpperHint =>
      'Only larger goals whose dates include this goal\'s due date are listed';

  @override
  String get taskUpperClear => 'Not part of any goal';

  @override
  String get reviewCategoriesTitle => 'Where the time went';

  @override
  String reviewCategoriesTotal(int count, String time) {
    return '$count checked off · $time, by planned length';
  }

  @override
  String reviewCategoriesUntimed(int count) {
    return '$count without a length, counted only';
  }

  @override
  String get reviewCategoriesByGoal => 'By goal';

  @override
  String get reviewCategoriesByCategory => 'By category';

  @override
  String reviewTimeShared(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count tasks count',
      one: '$count task counts',
    );
    return '$_temp0 toward more than one goal, so the goals add up to more than the total time';
  }

  @override
  String reviewTimeGoalMore(String title, int count) {
    return '$title ($count goals)';
  }

  @override
  String reviewCategoriesCount(int count) {
    return '$count done';
  }

  @override
  String reviewCategoriesTotalCount(int count) {
    return '$count checked off';
  }

  @override
  String reviewCategoriesSum(int count, String time) {
    return '$count · $time';
  }

  @override
  String reviewCategoriesHours(int h) {
    return '$h h';
  }

  @override
  String reviewCategoriesMinutes(int m) {
    return '$m min';
  }

  @override
  String reviewCategoriesHoursMinutes(int h, int m) {
    return '$h h $m min';
  }

  @override
  String get reviewCategoriesUnsorted => 'Not sorted yet';

  @override
  String reviewCategoriesSort(int count) {
    return 'Sort with AI ($count left)';
  }

  @override
  String reviewCategoriesSorting(int count) {
    return 'Sorting, $count left';
  }

  @override
  String reviewCategoriesCost(int points) {
    return 'Sends these task and goal titles to the AI. This will cost about $points point(s). Sorted ones aren\'t charged again, unless you\'ve set a new goal.';
  }

  @override
  String get reviewCategoriesGuess => 'AI guess';

  @override
  String get reviewCategoriesYes => 'Yes';

  @override
  String get reviewCategoriesNo => 'No';

  @override
  String get reviewCategoriesChange => 'Change category';

  @override
  String get reviewCategoriesMajor => 'Category';

  @override
  String get reviewCategoriesSub => 'Subcategory (optional)';

  @override
  String reviewCategoriesSameName(int count) {
    return 'All $count with this name will change.';
  }

  @override
  String get reviewCategoriesSameLater =>
      'Future ones with this name will follow this too.';

  @override
  String get reviewCategoriesWork => 'Work';

  @override
  String get reviewCategoriesGrowth => 'Learning';

  @override
  String get reviewCategoriesHealth => 'Health';

  @override
  String get reviewCategoriesMind => 'Wellbeing';

  @override
  String get reviewCategoriesFamily => 'Family';

  @override
  String get reviewCategoriesSocial => 'Social';

  @override
  String get reviewCategoriesFinance => 'Money';

  @override
  String get reviewCategoriesChores => 'Chores';

  @override
  String get reviewCategoriesLeisure => 'Leisure';

  @override
  String get reviewCategoriesOther => 'Other';

  @override
  String get reviewCategoriesNewMajor => 'New category';

  @override
  String get reviewCategoriesNameIt => 'Name it';

  @override
  String get glyphRule => 'One Chinese character, or one or two letters';
}
