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
  String get inlineChatExpand => 'Expand chat';

  @override
  String get inlineChatCollapse => 'Collapse chat';

  @override
  String get inlineChatHintCalendar => 'Tell your secretary about this day…';

  @override
  String get inlineChatHintTask => 'Tell your secretary about this task…';

  @override
  String get taskDeleteAction => 'Delete';

  @override
  String get taskDeleteTooltip => 'Delete task';

  @override
  String voiceStatusRecording(int seconds) {
    return 'Release to finish, swipe up to cancel · ${seconds}s';
  }

  @override
  String get voiceStatusCancel => 'Release to cancel';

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
      'Your account will be deactivated immediately. Chat history, tasks, and calendar data will be deleted. This cannot be undone. Orders and credit history will be kept anonymously. Delete your account?';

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
  String get aboutFeedbackLabel => 'Feedback';

  @override
  String get aboutBusinessLabel => 'Business';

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
  String get aboutFeatureVoiceHint => 'Voice input and replies';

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
  String get pluginBuilderSavesYes => 'It saves things';

  @override
  String get pluginBuilderSavesNo => 'It saves nothing';

  @override
  String get pluginBuilderPartDoes => 'What your secretary does';

  @override
  String get pluginBuilderDoesSave => 'Save a record';

  @override
  String get pluginBuilderDoesRecent => 'Tell me what\'s recent';

  @override
  String get pluginBuilderDoesWrite => 'Write what I want';

  @override
  String get pluginBuilderDoesPlan => 'Turn it into tasks';

  @override
  String pluginBuilderAddDoes(int max) {
    return '+ Add another (up to $max)';
  }

  @override
  String get pluginBuilderSayHint => 'What you\'ll say';

  @override
  String get pluginBuilderWithRecent =>
      'Include what I saved in the last 7 days';

  @override
  String get pluginBuilderWithStored => 'Include what\'s still saved';

  @override
  String get pluginBuilderPartDaily => 'A card every day';

  @override
  String get pluginBuilderCardNone => 'None';

  @override
  String get pluginBuilderCardSummary => 'Yesterday and this week';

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
  String get pluginBuilderScenePageInbox => 'When you want to see what\'s left';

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
  String get pluginBuilderCollapse => 'Close';

  @override
  String get pluginBuilderFieldsTitle => 'What to save each time';

  @override
  String get pluginBuilderFieldHint => 'e.g. Reps';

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
  String get pluginBuilderSayStore => 'When something comes to mind, say';

  @override
  String get pluginBuilderSayPlan => 'When you want to plan, say';

  @override
  String get pluginBuilderInboxHint =>
      'All written for you. If you\'re happy with it, just go on';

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
    return '$count/$max. Every reply follows this';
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
  String pluginBuilderMissing(String items) {
    return 'Still needed: $items';
  }

  @override
  String get pluginBuilderNeedName => 'a name';

  @override
  String get pluginBuilderNeedGlyph => 'the icon character';

  @override
  String get pluginBuilderNeedIntro => 'a one-line intro';

  @override
  String get pluginBuilderNeedFields => 'what to save each time';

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
      'It already has records, so you can only add options';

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
  String get pluginBuilderTemplateTitle => 'Where do you want to start?';

  @override
  String get pluginBuilderName => 'Name';

  @override
  String get pluginBuilderIntro => 'One-line intro';

  @override
  String get pluginBuilderGlyph => 'Icon character';

  @override
  String get pluginBuilderColor => 'Color';

  @override
  String get pluginBuilderPreviewLabel => 'How it will look';

  @override
  String pluginBuilderTooLong(int max) {
    return 'At most $max characters';
  }

  @override
  String get pluginBuilderRequired => 'This is required';

  @override
  String get pluginBuilderRecordTitle => 'What should it record?';

  @override
  String get pluginBuilderRecordNone => 'Nothing';

  @override
  String get pluginBuilderRecordBook => 'Record book';

  @override
  String pluginBuilderAddField(int max) {
    return '+ Add a field (up to $max)';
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
  String get pluginBuilderUnit => 'Unit';

  @override
  String get pluginBuilderOptions => 'Options (comma-separated)';

  @override
  String get pluginBuilderAbilitiesTitle => 'When should the secretary use it?';

  @override
  String get pluginBuilderAbilityAction => 'Action';

  @override
  String get pluginBuilderActionAddRecord => 'Add a record';

  @override
  String get pluginBuilderActionShowRecent => 'Show recent';

  @override
  String get pluginBuilderActionAskModel => 'Have the model write';

  @override
  String get pluginBuilderActionSuggestTasks => 'Suggest tasks';

  @override
  String get pluginBuilderWhen => 'When to use';

  @override
  String get pluginBuilderExample => 'You could say (optional)';

  @override
  String get pluginBuilderPrompt => 'Prompt';

  @override
  String get pluginBuilderRecentDays =>
      'Include records from the last few days';

  @override
  String pluginBuilderAddAbility(int max) {
    return '+ Add another (up to $max)';
  }

  @override
  String pluginBuilderSayExample(String text) {
    return 'You could tell your secretary: \"$text\"';
  }

  @override
  String get pluginBuilderDailyTitle => 'Show a card every day?';

  @override
  String get pluginBuilderDailyNone => 'No';

  @override
  String get pluginBuilderDailyPool => 'Content pool';

  @override
  String get pluginBuilderDailyModel => 'Written by the model';

  @override
  String get pluginBuilderDailySummary => 'Record summary';

  @override
  String get pluginBuilderPoolHint => 'One line per entry';

  @override
  String get pluginBuilderPoolOrderSequential => 'In order';

  @override
  String get pluginBuilderPoolOrderRandom => 'Random';

  @override
  String get pluginBuilderPageTitle => 'What should the plugin page show?';

  @override
  String get pluginBuilderPageNone => 'No plugin page';

  @override
  String get pluginBuilderPageRecords => 'Recent records';

  @override
  String get pluginBuilderPagePool => 'Content pool';

  @override
  String get pluginBuilderPageText => 'A short text';

  @override
  String get pluginBuilderModelPlaceholder =>
      '(The model\'s reply from your prompt will appear here)';

  @override
  String pluginBuilderPreviewToday(int count) {
    return 'Today: $count entries';
  }

  @override
  String pluginBuilderPreviewSumField(
      String label, int today, String unit, int week) {
    return '$label: $today$unit today, $week$unit this week';
  }

  @override
  String pluginBuilderPreviewStreakField(String label, int days) {
    return '$label: $days-day streak';
  }

  @override
  String get pluginBuilderPreviewSampleToday => 'Today';

  @override
  String get pluginBuilderPreviewSampleYesterday => 'Yesterday';

  @override
  String get pluginBuilderPreviewSampleText => 'Sample';

  @override
  String get pluginBuilderPreviewSampleYes => 'Yes';

  @override
  String get pluginBuilderFieldLabel => 'Field name';

  @override
  String get pluginBuilderAppendOptionsHint => 'More options (comma-separated)';

  @override
  String get pluginBuilderAppendOption => 'Add';

  @override
  String pluginBuilderTooManyOptions(int max) {
    return 'At most $max options';
  }

  @override
  String pluginBuilderOptionTooLong(int max) {
    return 'Each option: at most $max characters';
  }

  @override
  String pluginBuilderRecentDaysTooMany(int max) {
    return 'At most $max days';
  }

  @override
  String pluginBuilderTooManyPool(int max) {
    return 'At most $max entries';
  }

  @override
  String pluginBuilderPoolItemTooLong(int max) {
    return 'Each entry: at most $max characters';
  }

  @override
  String get pluginBuilderTabDetail => 'Details';

  @override
  String get pluginBuilderTabPage => 'Plugin page';

  @override
  String get pluginBuilderTabDaily => 'Daily card';

  @override
  String get pluginBuilderTabChat => 'In chat';

  @override
  String get pluginBuilderNoDailyCard => 'This plugin has no daily card';
}
