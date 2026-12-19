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
  String chatReleaseToSend(int seconds) {
    return 'Release to send ${seconds}s';
  }

  @override
  String get chatAndroidMicTooltip =>
      'Use the microphone on your keyboard for voice input';

  @override
  String get chatAndroidMicHint =>
      'Tap the 🎤 microphone at the bottom right of your keyboard for voice input';

  @override
  String chatVoiceUnavailable(String detail) {
    return 'Voice input isn\'t available: $detail';
  }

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
      other: '# items',
      one: '# item',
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
  String get taskDetailEditHint =>
      'To edit time, title, or other details, let the assistant know in chat.';
}
