import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_zh.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
      : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
    delegate,
    GlobalMaterialLocalizations.delegate,
    GlobalCupertinoLocalizations.delegate,
    GlobalWidgetsLocalizations.delegate,
  ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('zh')
  ];

  /// No description provided for @appName.
  ///
  /// In zh, this message translates to:
  /// **'我的秘书'**
  String get appName;

  /// No description provided for @tabChat.
  ///
  /// In zh, this message translates to:
  /// **'聊天'**
  String get tabChat;

  /// No description provided for @tabCalendar.
  ///
  /// In zh, this message translates to:
  /// **'日历'**
  String get tabCalendar;

  /// No description provided for @tabMine.
  ///
  /// In zh, this message translates to:
  /// **'我的'**
  String get tabMine;

  /// No description provided for @settingsLanguage.
  ///
  /// In zh, this message translates to:
  /// **'语言'**
  String get settingsLanguage;

  /// No description provided for @languageSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择语言'**
  String get languageSheetTitle;

  /// No description provided for @errorGeneric.
  ///
  /// In zh, this message translates to:
  /// **'操作失败，请稍后重试'**
  String get errorGeneric;

  /// No description provided for @errorNetwork.
  ///
  /// In zh, this message translates to:
  /// **'网络连接失败，请检查网络后重试'**
  String get errorNetwork;

  /// No description provided for @errorThrottled.
  ///
  /// In zh, this message translates to:
  /// **'操作太频繁，请稍后再试'**
  String get errorThrottled;

  /// No description provided for @errorValidation.
  ///
  /// In zh, this message translates to:
  /// **'请检查输入内容是否完整、格式是否正确'**
  String get errorValidation;

  /// No description provided for @commonCancel.
  ///
  /// In zh, this message translates to:
  /// **'取消'**
  String get commonCancel;

  /// No description provided for @commonRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get commonRetry;

  /// No description provided for @commonConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认'**
  String get commonConfirm;

  /// No description provided for @commonClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get commonClose;

  /// No description provided for @commonSubmit.
  ///
  /// In zh, this message translates to:
  /// **'提交'**
  String get commonSubmit;

  /// No description provided for @commonClear.
  ///
  /// In zh, this message translates to:
  /// **'清除'**
  String get commonClear;

  /// No description provided for @authEmail.
  ///
  /// In zh, this message translates to:
  /// **'邮箱'**
  String get authEmail;

  /// No description provided for @authEmailCode.
  ///
  /// In zh, this message translates to:
  /// **'邮箱验证码'**
  String get authEmailCode;

  /// No description provided for @authPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码'**
  String get authPassword;

  /// No description provided for @authNewPassword.
  ///
  /// In zh, this message translates to:
  /// **'新密码'**
  String get authNewPassword;

  /// No description provided for @authSetPassword.
  ///
  /// In zh, this message translates to:
  /// **'设置密码'**
  String get authSetPassword;

  /// No description provided for @authPasswordHint.
  ///
  /// In zh, this message translates to:
  /// **'8–64 位，需同时包含字母和数字'**
  String get authPasswordHint;

  /// No description provided for @authPasswordTooShort.
  ///
  /// In zh, this message translates to:
  /// **'密码至少需要 8 位'**
  String get authPasswordTooShort;

  /// No description provided for @authPasswordTooLong.
  ///
  /// In zh, this message translates to:
  /// **'密码最多 64 位'**
  String get authPasswordTooLong;

  /// No description provided for @authPasswordNeedsBoth.
  ///
  /// In zh, this message translates to:
  /// **'密码需要同时包含字母和数字'**
  String get authPasswordNeedsBoth;

  /// No description provided for @authCodeSent.
  ///
  /// In zh, this message translates to:
  /// **'验证码已发送，请查收邮件（可能在垃圾邮件里）'**
  String get authCodeSent;

  /// No description provided for @authCodeSendFailed.
  ///
  /// In zh, this message translates to:
  /// **'验证码发送失败，请稍后重试'**
  String get authCodeSendFailed;

  /// No description provided for @authGetCode.
  ///
  /// In zh, this message translates to:
  /// **'获取验证码'**
  String get authGetCode;

  /// No description provided for @authResendIn.
  ///
  /// In zh, this message translates to:
  /// **'{seconds}s 后重发'**
  String authResendIn(int seconds);

  /// No description provided for @authEnterValidEmail.
  ///
  /// In zh, this message translates to:
  /// **'请输入正确的邮箱地址'**
  String get authEnterValidEmail;

  /// No description provided for @authEnterEmailFirst.
  ///
  /// In zh, this message translates to:
  /// **'请先输入正确的邮箱地址'**
  String get authEnterEmailFirst;

  /// No description provided for @authEnterCode.
  ///
  /// In zh, this message translates to:
  /// **'请输入邮箱收到的 6 位验证码'**
  String get authEnterCode;

  /// No description provided for @loginTagline.
  ///
  /// In zh, this message translates to:
  /// **'用自然语言管理你的任务与日程'**
  String get loginTagline;

  /// No description provided for @loginSubmit.
  ///
  /// In zh, this message translates to:
  /// **'登录'**
  String get loginSubmit;

  /// No description provided for @loginPasswordRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入密码'**
  String get loginPasswordRequired;

  /// No description provided for @loginFailed.
  ///
  /// In zh, this message translates to:
  /// **'登录失败，请重试'**
  String get loginFailed;

  /// No description provided for @loginGoRegister.
  ///
  /// In zh, this message translates to:
  /// **'注册新账号'**
  String get loginGoRegister;

  /// No description provided for @loginForgotPassword.
  ///
  /// In zh, this message translates to:
  /// **'忘记密码？'**
  String get loginForgotPassword;

  /// No description provided for @loginAgreementPrefix.
  ///
  /// In zh, this message translates to:
  /// **'登录即表示你已阅读并同意'**
  String get loginAgreementPrefix;

  /// No description provided for @legalTermsLink.
  ///
  /// In zh, this message translates to:
  /// **'《用户协议》'**
  String get legalTermsLink;

  /// No description provided for @legalPrivacyLink.
  ///
  /// In zh, this message translates to:
  /// **'《隐私政策》'**
  String get legalPrivacyLink;

  /// No description provided for @legalAnd.
  ///
  /// In zh, this message translates to:
  /// **'和'**
  String get legalAnd;

  /// No description provided for @registerTitle.
  ///
  /// In zh, this message translates to:
  /// **'注册账号'**
  String get registerTitle;

  /// No description provided for @registerAgreeFirst.
  ///
  /// In zh, this message translates to:
  /// **'请先勾选同意《用户协议》和《隐私政策》'**
  String get registerAgreeFirst;

  /// No description provided for @registerAgreementPrefix.
  ///
  /// In zh, this message translates to:
  /// **'我已阅读并同意'**
  String get registerAgreementPrefix;

  /// No description provided for @registerFailed.
  ///
  /// In zh, this message translates to:
  /// **'注册失败，请重试'**
  String get registerFailed;

  /// No description provided for @registerSubmit.
  ///
  /// In zh, this message translates to:
  /// **'注册并登录'**
  String get registerSubmit;

  /// No description provided for @forgotTitle.
  ///
  /// In zh, this message translates to:
  /// **'重置密码'**
  String get forgotTitle;

  /// No description provided for @forgotEmailLabel.
  ///
  /// In zh, this message translates to:
  /// **'注册时使用的邮箱'**
  String get forgotEmailLabel;

  /// No description provided for @forgotEmailFirst.
  ///
  /// In zh, this message translates to:
  /// **'请先输入注册时使用的邮箱'**
  String get forgotEmailFirst;

  /// No description provided for @forgotDone.
  ///
  /// In zh, this message translates to:
  /// **'密码已重置，请用新密码登录'**
  String get forgotDone;

  /// No description provided for @forgotFailed.
  ///
  /// In zh, this message translates to:
  /// **'重置失败，请重试'**
  String get forgotFailed;

  /// No description provided for @forgotSubmit.
  ///
  /// In zh, this message translates to:
  /// **'重置密码'**
  String get forgotSubmit;

  /// No description provided for @chatGreetingEvening.
  ///
  /// In zh, this message translates to:
  /// **'好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。'**
  String get chatGreetingEvening;

  /// No description provided for @chatGreetingMorningEmpty.
  ///
  /// In zh, this message translates to:
  /// **'早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。'**
  String get chatGreetingMorningEmpty;

  /// No description provided for @chatGreetingProgress.
  ///
  /// In zh, this message translates to:
  /// **'现在进行到哪里了？有需要调整今天安排的吗？'**
  String get chatGreetingProgress;

  /// No description provided for @chatGreetingMorning.
  ///
  /// In zh, this message translates to:
  /// **'早上好！今天有以下安排：\n{titles}{more}\n\n有什么需要调整的吗？'**
  String chatGreetingMorning(String titles, String more);

  /// No description provided for @chatGreetingStartTime.
  ///
  /// In zh, this message translates to:
  /// **'（{time}）'**
  String chatGreetingStartTime(String time);

  /// No description provided for @chatGreetingTotal.
  ///
  /// In zh, this message translates to:
  /// **'…共{count}项'**
  String chatGreetingTotal(int count);

  /// No description provided for @chatTimeYesterday.
  ///
  /// In zh, this message translates to:
  /// **'昨天 {time}'**
  String chatTimeYesterday(String time);

  /// No description provided for @chatTitleStreaming.
  ///
  /// In zh, this message translates to:
  /// **'正在思考…'**
  String get chatTitleStreaming;

  /// No description provided for @chatTitleIdle.
  ///
  /// In zh, this message translates to:
  /// **'随时为您服务'**
  String get chatTitleIdle;

  /// No description provided for @chatTtsOn.
  ///
  /// In zh, this message translates to:
  /// **'开启语音播报'**
  String get chatTtsOn;

  /// No description provided for @chatTtsOff.
  ///
  /// In zh, this message translates to:
  /// **'关闭语音播报'**
  String get chatTtsOff;

  /// No description provided for @chatInputHint.
  ///
  /// In zh, this message translates to:
  /// **'有什么想安排的…'**
  String get chatInputHint;

  /// No description provided for @chatInputHintNoCredits.
  ///
  /// In zh, this message translates to:
  /// **'点数不足，请先充值'**
  String get chatInputHintNoCredits;

  /// No description provided for @chatNoCreditsBanner.
  ///
  /// In zh, this message translates to:
  /// **'点数不足，点击充值继续使用'**
  String get chatNoCreditsBanner;

  /// No description provided for @chatTooLong.
  ///
  /// In zh, this message translates to:
  /// **'内容太长，请精简或分成几条说'**
  String get chatTooLong;

  /// No description provided for @chatReleaseToSend.
  ///
  /// In zh, this message translates to:
  /// **'松开发送 {seconds}s'**
  String chatReleaseToSend(int seconds);

  /// No description provided for @chatAndroidMicTooltip.
  ///
  /// In zh, this message translates to:
  /// **'请使用键盘上的麦克风进行语音输入'**
  String get chatAndroidMicTooltip;

  /// No description provided for @chatAndroidMicHint.
  ///
  /// In zh, this message translates to:
  /// **'请点击键盘右下角麦克风 🎤 进行语音输入'**
  String get chatAndroidMicHint;

  /// No description provided for @chatVoiceUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'语音识别不可用：{detail}'**
  String chatVoiceUnavailable(String detail);

  /// No description provided for @chatProactiveLabel.
  ///
  /// In zh, this message translates to:
  /// **'智能问候'**
  String get chatProactiveLabel;

  /// No description provided for @taskLevelYear.
  ///
  /// In zh, this message translates to:
  /// **'年'**
  String get taskLevelYear;

  /// No description provided for @taskLevelMonth.
  ///
  /// In zh, this message translates to:
  /// **'月'**
  String get taskLevelMonth;

  /// No description provided for @taskLevelWeek.
  ///
  /// In zh, this message translates to:
  /// **'周'**
  String get taskLevelWeek;

  /// No description provided for @taskLevelDay.
  ///
  /// In zh, this message translates to:
  /// **'日'**
  String get taskLevelDay;

  /// No description provided for @taskLevelUnknown.
  ///
  /// In zh, this message translates to:
  /// **'未知'**
  String get taskLevelUnknown;

  /// No description provided for @taskLevelTask.
  ///
  /// In zh, this message translates to:
  /// **'{level}级任务'**
  String taskLevelTask(String level);

  /// No description provided for @taskStatusDone.
  ///
  /// In zh, this message translates to:
  /// **'已完成'**
  String get taskStatusDone;

  /// No description provided for @taskStatusCancelled.
  ///
  /// In zh, this message translates to:
  /// **'已取消'**
  String get taskStatusCancelled;

  /// No description provided for @taskStatusNotStarted.
  ///
  /// In zh, this message translates to:
  /// **'未开始'**
  String get taskStatusNotStarted;

  /// No description provided for @taskStatusInProgress.
  ///
  /// In zh, this message translates to:
  /// **'进行中'**
  String get taskStatusInProgress;

  /// No description provided for @taskStatusUnconfirmed.
  ///
  /// In zh, this message translates to:
  /// **'未确认'**
  String get taskStatusUnconfirmed;

  /// No description provided for @calendarTitle.
  ///
  /// In zh, this message translates to:
  /// **'我的日历'**
  String get calendarTitle;

  /// No description provided for @calendarToday.
  ///
  /// In zh, this message translates to:
  /// **'今天'**
  String get calendarToday;

  /// No description provided for @calendarProgress.
  ///
  /// In zh, this message translates to:
  /// **'{done} / {total} 项已完成'**
  String calendarProgress(int done, int total);

  /// No description provided for @calendarTaskCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 项安排'**
  String calendarTaskCount(int count);

  /// No description provided for @calendarAllDone.
  ///
  /// In zh, this message translates to:
  /// **'全部完成'**
  String get calendarAllDone;

  /// No description provided for @calendarAbout.
  ///
  /// In zh, this message translates to:
  /// **'约{minutes}分钟'**
  String calendarAbout(int minutes);

  /// No description provided for @calendarCheckDone.
  ///
  /// In zh, this message translates to:
  /// **'「{title}」已完成，点击取消'**
  String calendarCheckDone(String title);

  /// No description provided for @calendarCheckUndo.
  ///
  /// In zh, this message translates to:
  /// **'标记「{title}」为已完成'**
  String calendarCheckUndo(String title);

  /// No description provided for @calendarEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无安排'**
  String get calendarEmpty;

  /// No description provided for @calendarEmptyHint.
  ///
  /// In zh, this message translates to:
  /// **'通过聊天添加任务'**
  String get calendarEmptyHint;

  /// No description provided for @taskDetailTitle.
  ///
  /// In zh, this message translates to:
  /// **'任务详情'**
  String get taskDetailTitle;

  /// No description provided for @taskDetailNotFound.
  ///
  /// In zh, this message translates to:
  /// **'任务不存在'**
  String get taskDetailNotFound;

  /// No description provided for @taskDetailAncestorsLabel.
  ///
  /// In zh, this message translates to:
  /// **'来源链路'**
  String get taskDetailAncestorsLabel;

  /// No description provided for @taskDetailTimeRange.
  ///
  /// In zh, this message translates to:
  /// **'时间段'**
  String get taskDetailTimeRange;

  /// No description provided for @taskDetailPeriodLabel.
  ///
  /// In zh, this message translates to:
  /// **'覆盖日期'**
  String get taskDetailPeriodLabel;

  /// No description provided for @taskDetailPeriodRange.
  ///
  /// In zh, this message translates to:
  /// **'{start} 至 {end}'**
  String taskDetailPeriodRange(String start, String end);

  /// No description provided for @taskDetailEstimate.
  ///
  /// In zh, this message translates to:
  /// **'预计耗时'**
  String get taskDetailEstimate;

  /// No description provided for @taskDetailEstimateValue.
  ///
  /// In zh, this message translates to:
  /// **'约 {minutes} 分钟'**
  String taskDetailEstimateValue(int minutes);

  /// No description provided for @taskDetailStatus.
  ///
  /// In zh, this message translates to:
  /// **'状态'**
  String get taskDetailStatus;

  /// No description provided for @taskDetailLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'加载失败，请稍后重试'**
  String get taskDetailLoadFailed;

  /// No description provided for @taskDetailMarkAsDone.
  ///
  /// In zh, this message translates to:
  /// **'标记为已完成'**
  String get taskDetailMarkAsDone;

  /// No description provided for @taskDetailNotes.
  ///
  /// In zh, this message translates to:
  /// **'备注'**
  String get taskDetailNotes;

  /// No description provided for @taskDetailEditHint.
  ///
  /// In zh, this message translates to:
  /// **'时间、标题等修改请通过聊天告知助手'**
  String get taskDetailEditHint;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'zh'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'zh':
      return AppLocalizationsZh();
  }

  throw FlutterError(
      'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
      'an issue with the localizations generation tool. Please file an issue '
      'on GitHub with a reproducible sample app and the gen-l10n configuration '
      'that was used.');
}
