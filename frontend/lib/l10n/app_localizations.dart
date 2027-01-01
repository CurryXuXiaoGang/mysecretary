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

  /// No description provided for @commonSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get commonSave;

  /// No description provided for @commonCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制'**
  String get commonCopy;

  /// No description provided for @commonCopied.
  ///
  /// In zh, this message translates to:
  /// **'已复制'**
  String get commonCopied;

  /// No description provided for @copyHint.
  ///
  /// In zh, this message translates to:
  /// **'长按消息或卡片可以复制'**
  String get copyHint;

  /// No description provided for @nameEnter.
  ///
  /// In zh, this message translates to:
  /// **'请输入名字'**
  String get nameEnter;

  /// No description provided for @nameTooLong.
  ///
  /// In zh, this message translates to:
  /// **'名字最多 20 个字符'**
  String get nameTooLong;

  /// No description provided for @nameBadChars.
  ///
  /// In zh, this message translates to:
  /// **'名字不能包含换行'**
  String get nameBadChars;

  /// No description provided for @nameSaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'保存失败，请稍后重试'**
  String get nameSaveFailed;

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

  /// No description provided for @authNickname.
  ///
  /// In zh, this message translates to:
  /// **'昵称'**
  String get authNickname;

  /// No description provided for @authEnterNickname.
  ///
  /// In zh, this message translates to:
  /// **'请输入昵称'**
  String get authEnterNickname;

  /// No description provided for @authNicknameTooLong.
  ///
  /// In zh, this message translates to:
  /// **'昵称最多 20 个字符'**
  String get authNicknameTooLong;

  /// No description provided for @authNicknameBadChars.
  ///
  /// In zh, this message translates to:
  /// **'昵称不能包含换行'**
  String get authNicknameBadChars;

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

  /// No description provided for @loginMfaCode.
  ///
  /// In zh, this message translates to:
  /// **'两步验证码'**
  String get loginMfaCode;

  /// No description provided for @loginMfaHint.
  ///
  /// In zh, this message translates to:
  /// **'请输入验证器里的 6 位验证码'**
  String get loginMfaHint;

  /// No description provided for @loginRetryInSeconds.
  ///
  /// In zh, this message translates to:
  /// **'（约 {seconds} 秒后可重试）'**
  String loginRetryInSeconds(int seconds);

  /// No description provided for @loginRetryInMinutes.
  ///
  /// In zh, this message translates to:
  /// **'（约 {minutes} 分钟后可重试）'**
  String loginRetryInMinutes(int minutes);

  /// No description provided for @loginRetryInHours.
  ///
  /// In zh, this message translates to:
  /// **'（约 {hours} 小时后可重试）'**
  String loginRetryInHours(int hours);

  /// No description provided for @loginRetryInHoursMinutes.
  ///
  /// In zh, this message translates to:
  /// **'（约 {hours} 小时 {minutes} 分钟后可重试）'**
  String loginRetryInHoursMinutes(int hours, int minutes);

  /// No description provided for @offlineTitle.
  ///
  /// In zh, this message translates to:
  /// **'暂时连不上'**
  String get offlineTitle;

  /// No description provided for @offlineKept.
  ///
  /// In zh, this message translates to:
  /// **'你的登录还在，连上以后接着用。'**
  String get offlineKept;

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

  /// No description provided for @chatSend.
  ///
  /// In zh, this message translates to:
  /// **'发送'**
  String get chatSend;

  /// No description provided for @inlineChatExpand.
  ///
  /// In zh, this message translates to:
  /// **'展开对话'**
  String get inlineChatExpand;

  /// No description provided for @inlineChatCollapse.
  ///
  /// In zh, this message translates to:
  /// **'收起对话'**
  String get inlineChatCollapse;

  /// No description provided for @inlineChatHintCalendar.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说这一天…'**
  String get inlineChatHintCalendar;

  /// No description provided for @inlineChatHintTask.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说这条任务…'**
  String get inlineChatHintTask;

  /// No description provided for @inlineChatHintReview.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说这个月…'**
  String get inlineChatHintReview;

  /// No description provided for @taskDeleteAction.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get taskDeleteAction;

  /// No description provided for @taskDeleteTooltip.
  ///
  /// In zh, this message translates to:
  /// **'删除任务'**
  String get taskDeleteTooltip;

  /// No description provided for @voiceStatusRecording.
  ///
  /// In zh, this message translates to:
  /// **'松开放进输入框 · {seconds}s'**
  String voiceStatusRecording(int seconds);

  /// No description provided for @voiceHintSend.
  ///
  /// In zh, this message translates to:
  /// **'↑ 上滑直接发送'**
  String get voiceHintSend;

  /// No description provided for @voiceHintEdit.
  ///
  /// In zh, this message translates to:
  /// **'↓ 下滑改字'**
  String get voiceHintEdit;

  /// No description provided for @voiceSendIncomplete.
  ///
  /// In zh, this message translates to:
  /// **'结果可能不完整，确认后再发送'**
  String get voiceSendIncomplete;

  /// No description provided for @voiceSendBusy.
  ///
  /// In zh, this message translates to:
  /// **'秘书还在回复，稍后再点发送'**
  String get voiceSendBusy;

  /// No description provided for @voiceClear.
  ///
  /// In zh, this message translates to:
  /// **'清除这次语音'**
  String get voiceClear;

  /// No description provided for @voiceGestureHint.
  ///
  /// In zh, this message translates to:
  /// **'下次按住时上滑直接发送，下滑改字'**
  String get voiceGestureHint;

  /// No description provided for @voiceStatusSend.
  ///
  /// In zh, this message translates to:
  /// **'↑ 松开发送'**
  String get voiceStatusSend;

  /// No description provided for @voiceStatusEdit.
  ///
  /// In zh, this message translates to:
  /// **'↓ 松开编辑'**
  String get voiceStatusEdit;

  /// No description provided for @voiceStatusSending.
  ///
  /// In zh, this message translates to:
  /// **'正在整理，完成后发送…'**
  String get voiceStatusSending;

  /// No description provided for @voiceMicLabel.
  ///
  /// In zh, this message translates to:
  /// **'语音输入'**
  String get voiceMicLabel;

  /// No description provided for @voiceMicStopHint.
  ///
  /// In zh, this message translates to:
  /// **'再点两下结束'**
  String get voiceMicStopHint;

  /// No description provided for @voiceStatusProcessing.
  ///
  /// In zh, this message translates to:
  /// **'正在整理…'**
  String get voiceStatusProcessing;

  /// No description provided for @voiceErrorPermission.
  ///
  /// In zh, this message translates to:
  /// **'需要麦克风权限才能语音输入，请在系统设置中开启'**
  String get voiceErrorPermission;

  /// No description provided for @voiceErrorBusy.
  ///
  /// In zh, this message translates to:
  /// **'语音服务繁忙，请稍后再试或改用键盘输入'**
  String get voiceErrorBusy;

  /// No description provided for @voiceErrorNoSound.
  ///
  /// In zh, this message translates to:
  /// **'没听到声音，请再说一次'**
  String get voiceErrorNoSound;

  /// No description provided for @voiceErrorUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'语音识别暂时不可用，请改用键盘输入'**
  String get voiceErrorUnavailable;

  /// No description provided for @voiceErrorEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没听清，请再说一次'**
  String get voiceErrorEmpty;

  /// No description provided for @voiceErrorLimit.
  ///
  /// In zh, this message translates to:
  /// **'已达到 60 秒上限'**
  String get voiceErrorLimit;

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

  /// No description provided for @taskStatusMissed.
  ///
  /// In zh, this message translates to:
  /// **'没做到'**
  String get taskStatusMissed;

  /// No description provided for @taskStatusMissedNote.
  ///
  /// In zh, this message translates to:
  /// **'没做到 · {note}'**
  String taskStatusMissedNote(String note);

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

  /// No description provided for @taskDetailPlanStopped.
  ///
  /// In zh, this message translates to:
  /// **'这个目标照着练的计划已停用，不会再往后排。已经排好的照常。'**
  String get taskDetailPlanStopped;

  /// No description provided for @taskDetailNotes.
  ///
  /// In zh, this message translates to:
  /// **'备注'**
  String get taskDetailNotes;

  /// No description provided for @settingsDefaultNickname.
  ///
  /// In zh, this message translates to:
  /// **'用户'**
  String get settingsDefaultNickname;

  /// No description provided for @settingsAccountBadge.
  ///
  /// In zh, this message translates to:
  /// **'私人秘书账户'**
  String get settingsAccountBadge;

  /// No description provided for @settingsSectionAssistant.
  ///
  /// In zh, this message translates to:
  /// **'助手设置'**
  String get settingsSectionAssistant;

  /// No description provided for @settingsAssistantAvatar.
  ///
  /// In zh, this message translates to:
  /// **'秘书头像'**
  String get settingsAssistantAvatar;

  /// No description provided for @settingsAssistantAvatarHint.
  ///
  /// In zh, this message translates to:
  /// **'点击更换助手形象'**
  String get settingsAssistantAvatarHint;

  /// No description provided for @settingsAssistantName.
  ///
  /// In zh, this message translates to:
  /// **'秘书名字'**
  String get settingsAssistantName;

  /// No description provided for @settingsNicknameDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'修改昵称'**
  String get settingsNicknameDialogTitle;

  /// No description provided for @settingsVoiceReply.
  ///
  /// In zh, this message translates to:
  /// **'语音播报'**
  String get settingsVoiceReply;

  /// No description provided for @settingsVoiceReplyHint.
  ///
  /// In zh, this message translates to:
  /// **'助手回复时自动朗读'**
  String get settingsVoiceReplyHint;

  /// No description provided for @settingsHabit.
  ///
  /// In zh, this message translates to:
  /// **'助手记住的习惯'**
  String get settingsHabit;

  /// No description provided for @settingsHabitHint.
  ///
  /// In zh, this message translates to:
  /// **'查看或清除助手记下的偏好'**
  String get settingsHabitHint;

  /// No description provided for @settingsSectionTime.
  ///
  /// In zh, this message translates to:
  /// **'时间偏好'**
  String get settingsSectionTime;

  /// No description provided for @settingsMorningGreeting.
  ///
  /// In zh, this message translates to:
  /// **'晨间问候'**
  String get settingsMorningGreeting;

  /// No description provided for @settingsNightSummary.
  ///
  /// In zh, this message translates to:
  /// **'晚间总结'**
  String get settingsNightSummary;

  /// No description provided for @settingsSleepStart.
  ///
  /// In zh, this message translates to:
  /// **'睡眠开始'**
  String get settingsSleepStart;

  /// No description provided for @settingsSleepEnd.
  ///
  /// In zh, this message translates to:
  /// **'睡眠结束'**
  String get settingsSleepEnd;

  /// No description provided for @settingsWorkStart.
  ///
  /// In zh, this message translates to:
  /// **'工作开始'**
  String get settingsWorkStart;

  /// No description provided for @settingsWorkEnd.
  ///
  /// In zh, this message translates to:
  /// **'工作结束'**
  String get settingsWorkEnd;

  /// No description provided for @settingsSectionSystem.
  ///
  /// In zh, this message translates to:
  /// **'系统'**
  String get settingsSectionSystem;

  /// No description provided for @settingsCalendarPermission.
  ///
  /// In zh, this message translates to:
  /// **'系统日历权限'**
  String get settingsCalendarPermission;

  /// No description provided for @settingsCalendarPermissionHint.
  ///
  /// In zh, this message translates to:
  /// **'允许写入任务到系统日历'**
  String get settingsCalendarPermissionHint;

  /// No description provided for @reminderChannelName.
  ///
  /// In zh, this message translates to:
  /// **'任务提醒'**
  String get reminderChannelName;

  /// No description provided for @pluginReminderChannelName.
  ///
  /// In zh, this message translates to:
  /// **'插件提醒'**
  String get pluginReminderChannelName;

  /// No description provided for @settingsReminder.
  ///
  /// In zh, this message translates to:
  /// **'任务提醒'**
  String get settingsReminder;

  /// No description provided for @settingsReminderPermissionOff.
  ///
  /// In zh, this message translates to:
  /// **'通知权限已关闭'**
  String get settingsReminderPermissionOff;

  /// No description provided for @settingsReminderHint.
  ///
  /// In zh, this message translates to:
  /// **'任务开始时发一条通知'**
  String get settingsReminderHint;

  /// No description provided for @settingsOpenSystemSettings.
  ///
  /// In zh, this message translates to:
  /// **'去系统设置'**
  String get settingsOpenSystemSettings;

  /// No description provided for @settingsExactOff.
  ///
  /// In zh, this message translates to:
  /// **'精确提醒未开启，通知可能晚几分钟'**
  String get settingsExactOff;

  /// No description provided for @settingsExactEnable.
  ///
  /// In zh, this message translates to:
  /// **'去开启精确提醒'**
  String get settingsExactEnable;

  /// No description provided for @settingsReminderDenied.
  ///
  /// In zh, this message translates to:
  /// **'未授予通知权限，任务提醒未开启'**
  String get settingsReminderDenied;

  /// No description provided for @settingsReminderDialogBody.
  ///
  /// In zh, this message translates to:
  /// **'需要通知权限才能在任务开始时提醒你，请到系统设置里开启'**
  String get settingsReminderDialogBody;

  /// No description provided for @settingsGoToSettings.
  ///
  /// In zh, this message translates to:
  /// **'去设置'**
  String get settingsGoToSettings;

  /// No description provided for @settingsUsageStats.
  ///
  /// In zh, this message translates to:
  /// **'使用数据统计'**
  String get settingsUsageStats;

  /// No description provided for @settingsUsageStatsHint.
  ///
  /// In zh, this message translates to:
  /// **'记录用了哪些功能，不记内容'**
  String get settingsUsageStatsHint;

  /// No description provided for @settingsSectionAbout.
  ///
  /// In zh, this message translates to:
  /// **'关于'**
  String get settingsSectionAbout;

  /// No description provided for @settingsFeedback.
  ///
  /// In zh, this message translates to:
  /// **'意见反馈'**
  String get settingsFeedback;

  /// No description provided for @settingsFeedbackHint.
  ///
  /// In zh, this message translates to:
  /// **'遇到问题或有建议，告诉我们'**
  String get settingsFeedbackHint;

  /// No description provided for @settingsAboutUs.
  ///
  /// In zh, this message translates to:
  /// **'关于我们'**
  String get settingsAboutUs;

  /// No description provided for @legalTermsTitle.
  ///
  /// In zh, this message translates to:
  /// **'用户协议'**
  String get legalTermsTitle;

  /// No description provided for @legalPrivacyTitle.
  ///
  /// In zh, this message translates to:
  /// **'隐私政策'**
  String get legalPrivacyTitle;

  /// No description provided for @settingsSectionAccount.
  ///
  /// In zh, this message translates to:
  /// **'账户'**
  String get settingsSectionAccount;

  /// No description provided for @settingsLogout.
  ///
  /// In zh, this message translates to:
  /// **'退出登录'**
  String get settingsLogout;

  /// No description provided for @settingsLogoutConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认退出吗？退出后需重新登录'**
  String get settingsLogoutConfirm;

  /// No description provided for @settingsLogoutAction.
  ///
  /// In zh, this message translates to:
  /// **'退出'**
  String get settingsLogoutAction;

  /// No description provided for @settingsDeleteAccount.
  ///
  /// In zh, this message translates to:
  /// **'注销账户'**
  String get settingsDeleteAccount;

  /// No description provided for @settingsDeleteFailed.
  ///
  /// In zh, this message translates to:
  /// **'注销失败，请稍后重试'**
  String get settingsDeleteFailed;

  /// No description provided for @settingsBalance.
  ///
  /// In zh, this message translates to:
  /// **'{balance} 点'**
  String settingsBalance(int balance);

  /// No description provided for @settingsEstimatedReplies.
  ///
  /// In zh, this message translates to:
  /// **'≈ {count} 条 AI 回复'**
  String settingsEstimatedReplies(int count);

  /// No description provided for @settingsTopUp.
  ///
  /// In zh, this message translates to:
  /// **'充值'**
  String get settingsTopUp;

  /// No description provided for @testBannerText.
  ///
  /// In zh, this message translates to:
  /// **'测试账户 · 每天 04:00 自动清空'**
  String get testBannerText;

  /// No description provided for @testBannerSwitchBack.
  ///
  /// In zh, this message translates to:
  /// **'切回我的账户'**
  String get testBannerSwitchBack;

  /// No description provided for @settingsSwitchToTest.
  ///
  /// In zh, this message translates to:
  /// **'切换到测试账户'**
  String get settingsSwitchToTest;

  /// No description provided for @settingsSwitchBack.
  ///
  /// In zh, this message translates to:
  /// **'切回我的账户'**
  String get settingsSwitchBack;

  /// No description provided for @settingsResetTestData.
  ///
  /// In zh, this message translates to:
  /// **'清空测试数据'**
  String get settingsResetTestData;

  /// No description provided for @settingsResetTestConfirm.
  ///
  /// In zh, this message translates to:
  /// **'测试账户里的聊天、任务和已安装的插件都会被删除，点数恢复到初始值。确认清空吗？'**
  String get settingsResetTestConfirm;

  /// No description provided for @settingsResetTestAction.
  ///
  /// In zh, this message translates to:
  /// **'清空'**
  String get settingsResetTestAction;

  /// No description provided for @settingsResetTestDone.
  ///
  /// In zh, this message translates to:
  /// **'测试数据已清空'**
  String get settingsResetTestDone;

  /// No description provided for @settingsResetTestFailed.
  ///
  /// In zh, this message translates to:
  /// **'清空失败，请稍后重试'**
  String get settingsResetTestFailed;

  /// No description provided for @settingsSwitchFailed.
  ///
  /// In zh, this message translates to:
  /// **'切换失败，请稍后重试'**
  String get settingsSwitchFailed;

  /// No description provided for @settingsTestNoDeviceEffects.
  ///
  /// In zh, this message translates to:
  /// **'测试账户不写系统日历、不发通知'**
  String get settingsTestNoDeviceEffects;

  /// No description provided for @settingsDeleteWarning.
  ///
  /// In zh, this message translates to:
  /// **'注销后账户立即停用，聊天记录、任务和日历数据将被清除，您在博客的点赞、收藏和评论也会删除。您是博客作者的话，文章和图片也会全部删除；想保留文章，请先在博客退出写作。您上架到插件市场的插件也会停用，已经装了的人不能再使用。此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？'**
  String get settingsDeleteWarning;

  /// No description provided for @settingsDeleteConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认注销'**
  String get settingsDeleteConfirm;

  /// No description provided for @settingsHabitEmpty.
  ///
  /// In zh, this message translates to:
  /// **'助手还没有记住你的习惯。聊天时告诉它你的偏好，它会自己记下来。'**
  String get settingsHabitEmpty;

  /// No description provided for @settingsHabitClearHint.
  ///
  /// In zh, this message translates to:
  /// **'清除后助手不再带着这些内容，之后聊天时还会重新记下新的习惯。'**
  String get settingsHabitClearHint;

  /// No description provided for @settingsHabitClearFailed.
  ///
  /// In zh, this message translates to:
  /// **'清除失败，请稍后重试'**
  String get settingsHabitClearFailed;

  /// No description provided for @settingsHabitCleared.
  ///
  /// In zh, this message translates to:
  /// **'已清除助手记住的习惯'**
  String get settingsHabitCleared;

  /// No description provided for @feedbackPublicNotice.
  ///
  /// In zh, this message translates to:
  /// **'内容会匿名公开在 GitHub，请勿填写个人信息'**
  String get feedbackPublicNotice;

  /// No description provided for @feedbackBody.
  ///
  /// In zh, this message translates to:
  /// **'遇到的问题或想要的功能，都可以告诉我们'**
  String get feedbackBody;

  /// No description provided for @feedbackCategoryBug.
  ///
  /// In zh, this message translates to:
  /// **'问题'**
  String get feedbackCategoryBug;

  /// No description provided for @feedbackCategoryIdea.
  ///
  /// In zh, this message translates to:
  /// **'建议'**
  String get feedbackCategoryIdea;

  /// No description provided for @feedbackCategoryOther.
  ///
  /// In zh, this message translates to:
  /// **'其他'**
  String get feedbackCategoryOther;

  /// No description provided for @feedbackHint.
  ///
  /// In zh, this message translates to:
  /// **'请描述你遇到的问题或建议'**
  String get feedbackHint;

  /// No description provided for @feedbackSubmitFailed.
  ///
  /// In zh, this message translates to:
  /// **'提交失败，请稍后重试'**
  String get feedbackSubmitFailed;

  /// No description provided for @feedbackSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已收到，感谢反馈'**
  String get feedbackSuccess;

  /// No description provided for @aboutProductName.
  ///
  /// In zh, this message translates to:
  /// **'私人秘书'**
  String get aboutProductName;

  /// No description provided for @aboutTagline.
  ///
  /// In zh, this message translates to:
  /// **'您的智能日程管理助手'**
  String get aboutTagline;

  /// No description provided for @aboutVersion.
  ///
  /// In zh, this message translates to:
  /// **'应用版本'**
  String get aboutVersion;

  /// No description provided for @aboutUpdated.
  ///
  /// In zh, this message translates to:
  /// **'更新日期'**
  String get aboutUpdated;

  /// No description provided for @aboutUpdatedValue.
  ///
  /// In zh, this message translates to:
  /// **'2026年12月'**
  String get aboutUpdatedValue;

  /// No description provided for @aboutSectionProduct.
  ///
  /// In zh, this message translates to:
  /// **'产品介绍'**
  String get aboutSectionProduct;

  /// No description provided for @aboutProductBody.
  ///
  /// In zh, this message translates to:
  /// **'私人秘书是一款以自然语言对话为核心的智能日程管理应用。您只需用日常语言告诉助手您的计划，它便会自动拆解任务、合理安排时间，并同步到您的系统日历。\n\n无论是年度目标、项目计划还是今天的待办事项，私人秘书都能帮您从容应对。'**
  String get aboutProductBody;

  /// No description provided for @aboutSectionFeatures.
  ///
  /// In zh, this message translates to:
  /// **'核心功能'**
  String get aboutSectionFeatures;

  /// No description provided for @aboutSectionContact.
  ///
  /// In zh, this message translates to:
  /// **'联系我们'**
  String get aboutSectionContact;

  /// No description provided for @aboutContactEmail.
  ///
  /// In zh, this message translates to:
  /// **'联系邮箱'**
  String get aboutContactEmail;

  /// No description provided for @aboutCopyright.
  ///
  /// In zh, this message translates to:
  /// **'© 2026 我的秘书开源项目  保留所有权利'**
  String get aboutCopyright;

  /// No description provided for @aboutFeatureNatural.
  ///
  /// In zh, this message translates to:
  /// **'自然语言'**
  String get aboutFeatureNatural;

  /// No description provided for @aboutFeatureNaturalHint.
  ///
  /// In zh, this message translates to:
  /// **'用日常对话管理任务'**
  String get aboutFeatureNaturalHint;

  /// No description provided for @aboutFeatureBreakdown.
  ///
  /// In zh, this message translates to:
  /// **'AI 拆解'**
  String get aboutFeatureBreakdown;

  /// No description provided for @aboutFeatureBreakdownHint.
  ///
  /// In zh, this message translates to:
  /// **'自动分解复杂目标'**
  String get aboutFeatureBreakdownHint;

  /// No description provided for @aboutFeatureCalendar.
  ///
  /// In zh, this message translates to:
  /// **'日历同步'**
  String get aboutFeatureCalendar;

  /// No description provided for @aboutFeatureCalendarHint.
  ///
  /// In zh, this message translates to:
  /// **'任务同步系统日历'**
  String get aboutFeatureCalendarHint;

  /// No description provided for @aboutFeatureVoice.
  ///
  /// In zh, this message translates to:
  /// **'语音交互'**
  String get aboutFeatureVoice;

  /// No description provided for @aboutFeatureVoiceSwipeHint.
  ///
  /// In zh, this message translates to:
  /// **'按住说话，上滑发送'**
  String get aboutFeatureVoiceSwipeHint;

  /// No description provided for @legalLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'加载失败，请检查网络连接'**
  String get legalLoadFailed;

  /// No description provided for @legalAndSpaced.
  ///
  /// In zh, this message translates to:
  /// **' 和 '**
  String get legalAndSpaced;

  /// No description provided for @legalReconfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'协议更新'**
  String get legalReconfirmTitle;

  /// No description provided for @legalReconfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'我们更新了用户协议和隐私政策，请重新阅读并确认。'**
  String get legalReconfirmBody;

  /// No description provided for @legalReconfirmRead.
  ///
  /// In zh, this message translates to:
  /// **'请阅读：'**
  String get legalReconfirmRead;

  /// No description provided for @legalReconfirmAgree.
  ///
  /// In zh, this message translates to:
  /// **'我已阅读并同意'**
  String get legalReconfirmAgree;

  /// No description provided for @legalReconfirmSubmit.
  ///
  /// In zh, this message translates to:
  /// **'确认并继续'**
  String get legalReconfirmSubmit;

  /// No description provided for @legalReconfirmFailed.
  ///
  /// In zh, this message translates to:
  /// **'操作失败，请重试'**
  String get legalReconfirmFailed;

  /// No description provided for @onboardingTitle.
  ///
  /// In zh, this message translates to:
  /// **'基础设置'**
  String get onboardingTitle;

  /// No description provided for @onboardingTimezoneTitle.
  ///
  /// In zh, this message translates to:
  /// **'确认时区'**
  String get onboardingTimezoneTitle;

  /// No description provided for @onboardingTimezoneHint.
  ///
  /// In zh, this message translates to:
  /// **'确保你的日程安排时间准确'**
  String get onboardingTimezoneHint;

  /// No description provided for @onboardingTzShanghai.
  ///
  /// In zh, this message translates to:
  /// **'亚洲/上海（中国标准时间）'**
  String get onboardingTzShanghai;

  /// No description provided for @onboardingTzHongKong.
  ///
  /// In zh, this message translates to:
  /// **'亚洲/香港'**
  String get onboardingTzHongKong;

  /// No description provided for @onboardingGreetingTitle.
  ///
  /// In zh, this message translates to:
  /// **'设置问候时间'**
  String get onboardingGreetingTitle;

  /// No description provided for @onboardingGreetingHint.
  ///
  /// In zh, this message translates to:
  /// **'助手会在合适的时间主动为你打招呼'**
  String get onboardingGreetingHint;

  /// No description provided for @onboardingMorningLabel.
  ///
  /// In zh, this message translates to:
  /// **'晨间问候阈值（最早触发时间）'**
  String get onboardingMorningLabel;

  /// No description provided for @onboardingNightLabel.
  ///
  /// In zh, this message translates to:
  /// **'晚间总结时段（开始时间）'**
  String get onboardingNightLabel;

  /// No description provided for @onboardingScheduleTitle.
  ///
  /// In zh, this message translates to:
  /// **'设置时间段'**
  String get onboardingScheduleTitle;

  /// No description provided for @onboardingScheduleHint.
  ///
  /// In zh, this message translates to:
  /// **'自动排期时将默认避开这两个时段（除非你明确指定）'**
  String get onboardingScheduleHint;

  /// No description provided for @onboardingSleepPeriod.
  ///
  /// In zh, this message translates to:
  /// **'睡眠时段'**
  String get onboardingSleepPeriod;

  /// No description provided for @onboardingWorkPeriod.
  ///
  /// In zh, this message translates to:
  /// **'工作时段'**
  String get onboardingWorkPeriod;

  /// No description provided for @onboardingPeriodStart.
  ///
  /// In zh, this message translates to:
  /// **'开始'**
  String get onboardingPeriodStart;

  /// No description provided for @onboardingPeriodEnd.
  ///
  /// In zh, this message translates to:
  /// **'结束'**
  String get onboardingPeriodEnd;

  /// No description provided for @onboardingCalendarTitle.
  ///
  /// In zh, this message translates to:
  /// **'开启日历同步'**
  String get onboardingCalendarTitle;

  /// No description provided for @onboardingCalendarHint.
  ///
  /// In zh, this message translates to:
  /// **'每天打开 App 时，自动将当天任务同步到系统日历，无需手动设置'**
  String get onboardingCalendarHint;

  /// No description provided for @onboardingCalendarPermTitle.
  ///
  /// In zh, this message translates to:
  /// **'系统日历写入权限'**
  String get onboardingCalendarPermTitle;

  /// No description provided for @onboardingCalendarPermHint.
  ///
  /// In zh, this message translates to:
  /// **'仅用于写入当天任务，不会读取你的其他日历内容'**
  String get onboardingCalendarPermHint;

  /// No description provided for @onboardingCalendarGranted.
  ///
  /// In zh, this message translates to:
  /// **'已授权 ✓'**
  String get onboardingCalendarGranted;

  /// No description provided for @onboardingCalendarGrant.
  ///
  /// In zh, this message translates to:
  /// **'授权日历权限'**
  String get onboardingCalendarGrant;

  /// No description provided for @onboardingReminderHint.
  ///
  /// In zh, this message translates to:
  /// **'任务开始时发一条通知，只显示任务标题'**
  String get onboardingReminderHint;

  /// No description provided for @onboardingReminderEnabled.
  ///
  /// In zh, this message translates to:
  /// **'已开启 ✓'**
  String get onboardingReminderEnabled;

  /// No description provided for @onboardingReminderEnable.
  ///
  /// In zh, this message translates to:
  /// **'开启任务提醒'**
  String get onboardingReminderEnable;

  /// No description provided for @onboardingNext.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get onboardingNext;

  /// No description provided for @onboardingFinish.
  ///
  /// In zh, this message translates to:
  /// **'完成设置'**
  String get onboardingFinish;

  /// No description provided for @onboardingSkipHint.
  ///
  /// In zh, this message translates to:
  /// **'你可以稍后在\"我的\"页面重新开启此权限'**
  String get onboardingSkipHint;

  /// No description provided for @assistantAvatarSuit1.
  ///
  /// In zh, this message translates to:
  /// **'短发眼镜'**
  String get assistantAvatarSuit1;

  /// No description provided for @assistantAvatarSuit2.
  ///
  /// In zh, this message translates to:
  /// **'直发'**
  String get assistantAvatarSuit2;

  /// No description provided for @assistantAvatarSuit3.
  ///
  /// In zh, this message translates to:
  /// **'丸子头'**
  String get assistantAvatarSuit3;

  /// No description provided for @assistantAvatarSuit4.
  ///
  /// In zh, this message translates to:
  /// **'中长发'**
  String get assistantAvatarSuit4;

  /// No description provided for @assistantAvatarSuit5.
  ///
  /// In zh, this message translates to:
  /// **'男士眼镜'**
  String get assistantAvatarSuit5;

  /// No description provided for @assistantAvatarSuit6.
  ///
  /// In zh, this message translates to:
  /// **'男士短发'**
  String get assistantAvatarSuit6;

  /// No description provided for @assistantAvatarSuit7.
  ///
  /// In zh, this message translates to:
  /// **'男士微卷'**
  String get assistantAvatarSuit7;

  /// No description provided for @assistantAvatarSuit8.
  ///
  /// In zh, this message translates to:
  /// **'长卷发'**
  String get assistantAvatarSuit8;

  /// No description provided for @assistantAvatarLine1.
  ///
  /// In zh, this message translates to:
  /// **'线条·圆框'**
  String get assistantAvatarLine1;

  /// No description provided for @assistantAvatarLine2.
  ///
  /// In zh, this message translates to:
  /// **'线条·清爽'**
  String get assistantAvatarLine2;

  /// No description provided for @assistantAvatarLine3.
  ///
  /// In zh, this message translates to:
  /// **'线条·眼镜'**
  String get assistantAvatarLine3;

  /// No description provided for @assistantAvatarLine4.
  ///
  /// In zh, this message translates to:
  /// **'线条·柔和'**
  String get assistantAvatarLine4;

  /// No description provided for @assistantAvatarNeutral1.
  ///
  /// In zh, this message translates to:
  /// **'中性·碎发'**
  String get assistantAvatarNeutral1;

  /// No description provided for @assistantAvatarNeutral2.
  ///
  /// In zh, this message translates to:
  /// **'中性·圆框'**
  String get assistantAvatarNeutral2;

  /// No description provided for @assistantAvatarNeutral3.
  ///
  /// In zh, this message translates to:
  /// **'中性·黑框'**
  String get assistantAvatarNeutral3;

  /// No description provided for @assistantAvatarBrand.
  ///
  /// In zh, this message translates to:
  /// **'蓝色笔尖'**
  String get assistantAvatarBrand;

  /// No description provided for @assistantAvatarIconBriefcase.
  ///
  /// In zh, this message translates to:
  /// **'公文包'**
  String get assistantAvatarIconBriefcase;

  /// No description provided for @assistantAvatarIconClock.
  ///
  /// In zh, this message translates to:
  /// **'时钟'**
  String get assistantAvatarIconClock;

  /// No description provided for @assistantAvatarIconPen.
  ///
  /// In zh, this message translates to:
  /// **'钢笔'**
  String get assistantAvatarIconPen;

  /// No description provided for @assistantAvatarIconLaptop.
  ///
  /// In zh, this message translates to:
  /// **'笔记本电脑'**
  String get assistantAvatarIconLaptop;

  /// No description provided for @userAvatarOwner1.
  ///
  /// In zh, this message translates to:
  /// **'短发'**
  String get userAvatarOwner1;

  /// No description provided for @userAvatarOwner2.
  ///
  /// In zh, this message translates to:
  /// **'卷发圆框'**
  String get userAvatarOwner2;

  /// No description provided for @userAvatarOwner3.
  ///
  /// In zh, this message translates to:
  /// **'齐刘海波波头'**
  String get userAvatarOwner3;

  /// No description provided for @userAvatarOwner4.
  ///
  /// In zh, this message translates to:
  /// **'银发黑框'**
  String get userAvatarOwner4;

  /// No description provided for @userAvatarOwner5.
  ///
  /// In zh, this message translates to:
  /// **'蓝西装'**
  String get userAvatarOwner5;

  /// No description provided for @userAvatarOwner6.
  ///
  /// In zh, this message translates to:
  /// **'灰西装眼镜'**
  String get userAvatarOwner6;

  /// No description provided for @userAvatarOwner7.
  ///
  /// In zh, this message translates to:
  /// **'长发浅灰西装'**
  String get userAvatarOwner7;

  /// No description provided for @userAvatarOwner8.
  ///
  /// In zh, this message translates to:
  /// **'翻领毛衣'**
  String get userAvatarOwner8;

  /// No description provided for @userAvatarOwner9.
  ///
  /// In zh, this message translates to:
  /// **'墨镜'**
  String get userAvatarOwner9;

  /// No description provided for @userAvatarOwner10.
  ///
  /// In zh, this message translates to:
  /// **'波波头墨镜'**
  String get userAvatarOwner10;

  /// No description provided for @userAvatarOwner11.
  ///
  /// In zh, this message translates to:
  /// **'银发墨镜'**
  String get userAvatarOwner11;

  /// No description provided for @userAvatarOwner12.
  ///
  /// In zh, this message translates to:
  /// **'方框墨镜'**
  String get userAvatarOwner12;

  /// No description provided for @avatarPickUser.
  ///
  /// In zh, this message translates to:
  /// **'选择我的头像'**
  String get avatarPickUser;

  /// No description provided for @avatarPickAi.
  ///
  /// In zh, this message translates to:
  /// **'选择秘书头像'**
  String get avatarPickAi;

  /// No description provided for @billingPageTitle.
  ///
  /// In zh, this message translates to:
  /// **'充值'**
  String get billingPageTitle;

  /// No description provided for @billingSelectPackage.
  ///
  /// In zh, this message translates to:
  /// **'选择套餐'**
  String get billingSelectPackage;

  /// No description provided for @billingPackagesFailedRetry.
  ///
  /// In zh, this message translates to:
  /// **'套餐加载失败，点击重试'**
  String get billingPackagesFailedRetry;

  /// No description provided for @billingCurrentBalance.
  ///
  /// In zh, this message translates to:
  /// **'当前余额'**
  String get billingCurrentBalance;

  /// No description provided for @billingAlipayIcon.
  ///
  /// In zh, this message translates to:
  /// **'支'**
  String get billingAlipayIcon;

  /// No description provided for @billingPaymentMethod.
  ///
  /// In zh, this message translates to:
  /// **'支付方式：支付宝'**
  String get billingPaymentMethod;

  /// No description provided for @billingPayButton.
  ///
  /// In zh, this message translates to:
  /// **'支付宝支付'**
  String get billingPayButton;

  /// No description provided for @billingPayButtonWithPackage.
  ///
  /// In zh, this message translates to:
  /// **'支付宝支付  ¥{price}（{points} 点）'**
  String billingPayButtonWithPackage(String price, int points);

  /// No description provided for @billingBalance.
  ///
  /// In zh, this message translates to:
  /// **'{balance} 点'**
  String billingBalance(int balance);

  /// No description provided for @billingEstimatedReplies.
  ///
  /// In zh, this message translates to:
  /// **'≈ {count} 条 AI 回复'**
  String billingEstimatedReplies(int count);

  /// No description provided for @billingRecordsTitle.
  ///
  /// In zh, this message translates to:
  /// **'充值记录'**
  String get billingRecordsTitle;

  /// No description provided for @billingRecordsSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'最近 10 条'**
  String get billingRecordsSubtitle;

  /// No description provided for @billingRecordsFailedRetry.
  ///
  /// In zh, this message translates to:
  /// **'充值记录加载失败，点击重试'**
  String get billingRecordsFailedRetry;

  /// No description provided for @billingRecordsEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有充值记录'**
  String get billingRecordsEmpty;

  /// No description provided for @billingRecordLine.
  ///
  /// In zh, this message translates to:
  /// **'¥{amount} · {points} 点'**
  String billingRecordLine(String amount, int points);

  /// No description provided for @billingStatusPaid.
  ///
  /// In zh, this message translates to:
  /// **'已付款'**
  String get billingStatusPaid;

  /// No description provided for @billingStatusRefunding.
  ///
  /// In zh, this message translates to:
  /// **'退款中'**
  String get billingStatusRefunding;

  /// No description provided for @billingStatusRefunded.
  ///
  /// In zh, this message translates to:
  /// **'已退款'**
  String get billingStatusRefunded;

  /// No description provided for @billingBlockUsed.
  ///
  /// In zh, this message translates to:
  /// **'点数已被使用，不能退款'**
  String get billingBlockUsed;

  /// No description provided for @billingRefundExpired.
  ///
  /// In zh, this message translates to:
  /// **'已超过两个月，不能退款'**
  String get billingRefundExpired;

  /// No description provided for @billingBlockUnsupportedChannel.
  ///
  /// In zh, this message translates to:
  /// **'这笔订单暂不支持退款'**
  String get billingBlockUnsupportedChannel;

  /// No description provided for @billingBlockDefault.
  ///
  /// In zh, this message translates to:
  /// **'暂时不能退款'**
  String get billingBlockDefault;

  /// No description provided for @billingExplanationTitle.
  ///
  /// In zh, this message translates to:
  /// **'计费说明'**
  String get billingExplanationTitle;

  /// No description provided for @billingExplainPoint1.
  ///
  /// In zh, this message translates to:
  /// **'每次 AI 回复按实际内容自动扣点'**
  String get billingExplainPoint1;

  /// No description provided for @billingExplainPoint2.
  ///
  /// In zh, this message translates to:
  /// **'点数永久有效，不会过期'**
  String get billingExplainPoint2;

  /// No description provided for @billingExplainPoint3.
  ///
  /// In zh, this message translates to:
  /// **'新用户注册即赠 50 点'**
  String get billingExplainPoint3;

  /// No description provided for @billingRefundRulesTitle.
  ///
  /// In zh, this message translates to:
  /// **'退款规则'**
  String get billingRefundRulesTitle;

  /// No description provided for @billingConfirmingPayment.
  ///
  /// In zh, this message translates to:
  /// **'正在确认支付结果…'**
  String get billingConfirmingPayment;

  /// No description provided for @billingConfirmingHint.
  ///
  /// In zh, this message translates to:
  /// **'最长约 1 分钟，请不要退出'**
  String get billingConfirmingHint;

  /// No description provided for @billingAdded.
  ///
  /// In zh, this message translates to:
  /// **'点数已到账，已获得 {points} 点'**
  String billingAdded(int points);

  /// No description provided for @billingTopUpSuccess.
  ///
  /// In zh, this message translates to:
  /// **'充值成功，已获得 {points} 点'**
  String billingTopUpSuccess(int points);

  /// No description provided for @billingPaymentCancelled.
  ///
  /// In zh, this message translates to:
  /// **'已取消支付'**
  String get billingPaymentCancelled;

  /// No description provided for @billingPaymentFailed.
  ///
  /// In zh, this message translates to:
  /// **'支付没有成功，请重试'**
  String get billingPaymentFailed;

  /// No description provided for @billingAlipayNotInstalled.
  ///
  /// In zh, this message translates to:
  /// **'没有检测到支付宝，请先安装支付宝后再充值'**
  String get billingAlipayNotInstalled;

  /// No description provided for @billingPaymentPending.
  ///
  /// In zh, this message translates to:
  /// **'支付结果还在确认中。如果你已经付款，点数会在确认后自动到账'**
  String get billingPaymentPending;

  /// No description provided for @billingNotAvailable.
  ///
  /// In zh, this message translates to:
  /// **'暂未开放'**
  String get billingNotAvailable;

  /// No description provided for @billingRefundDone.
  ///
  /// In zh, this message translates to:
  /// **'退款成功：¥{amount} 将退回你的支付宝账户'**
  String billingRefundDone(String amount);

  /// No description provided for @billingRefundPending.
  ///
  /// In zh, this message translates to:
  /// **'退款正在处理，到账后会更新记录'**
  String get billingRefundPending;

  /// No description provided for @billingRefundFailed.
  ///
  /// In zh, this message translates to:
  /// **'退款失败，请稍后重试'**
  String get billingRefundFailed;

  /// No description provided for @billingApplyRefund.
  ///
  /// In zh, this message translates to:
  /// **'申请退款'**
  String get billingApplyRefund;

  /// No description provided for @billingConfirmRefund.
  ///
  /// In zh, this message translates to:
  /// **'确认退款'**
  String get billingConfirmRefund;

  /// No description provided for @billingRefundConfirmAmount.
  ///
  /// In zh, this message translates to:
  /// **'退款 ¥{amount}，款项退回你的原支付宝账户。'**
  String billingRefundConfirmAmount(String amount);

  /// No description provided for @billingRefundConfirmDeduct.
  ///
  /// In zh, this message translates to:
  /// **'将扣回这笔订单的 {points} 点，退款后不能恢复。'**
  String billingRefundConfirmDeduct(int points);

  /// No description provided for @billingLabelRecommended.
  ///
  /// In zh, this message translates to:
  /// **'推荐'**
  String get billingLabelRecommended;

  /// No description provided for @billingLabelBestValue.
  ///
  /// In zh, this message translates to:
  /// **'最划算'**
  String get billingLabelBestValue;

  /// No description provided for @billingDefaultPackage.
  ///
  /// In zh, this message translates to:
  /// **'充值'**
  String get billingDefaultPackage;

  /// No description provided for @billingPackagePoints.
  ///
  /// In zh, this message translates to:
  /// **'{points} 点'**
  String billingPackagePoints(int points);

  /// No description provided for @billingOrderFailed.
  ///
  /// In zh, this message translates to:
  /// **'下单失败，请稍后重试'**
  String get billingOrderFailed;

  /// No description provided for @billingTopUpFailed.
  ///
  /// In zh, this message translates to:
  /// **'充值失败，请稍后重试'**
  String get billingTopUpFailed;

  /// No description provided for @refundRule1.
  ///
  /// In zh, this message translates to:
  /// **'付款后两个月内，且这笔充值的点数一点都没用过，才能整笔退款。'**
  String get refundRule1;

  /// No description provided for @refundRule2.
  ///
  /// In zh, this message translates to:
  /// **'退款金额为这笔订单的实际支付金额，退回原支付宝账户。'**
  String get refundRule2;

  /// No description provided for @refundRule3.
  ///
  /// In zh, this message translates to:
  /// **'赠送的点数不能退款，也不计入可退金额。'**
  String get refundRule3;

  /// No description provided for @refundRule4.
  ///
  /// In zh, this message translates to:
  /// **'点数先使用赠送的，再按充值时间由早到晚使用。'**
  String get refundRule4;

  /// No description provided for @pluginsTitle.
  ///
  /// In zh, this message translates to:
  /// **'插件'**
  String get pluginsTitle;

  /// No description provided for @pluginsEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有安装插件'**
  String get pluginsEmpty;

  /// No description provided for @pluginsAll.
  ///
  /// In zh, this message translates to:
  /// **'全部插件'**
  String get pluginsAll;

  /// No description provided for @pluginsManage.
  ///
  /// In zh, this message translates to:
  /// **'管理插件'**
  String get pluginsManage;

  /// No description provided for @pluginsInstalledTitle.
  ///
  /// In zh, this message translates to:
  /// **'已安装的插件'**
  String get pluginsInstalledTitle;

  /// No description provided for @pluginsInstalledCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个插件'**
  String pluginsInstalledCount(int count);

  /// No description provided for @pluginInstall.
  ///
  /// In zh, this message translates to:
  /// **'安装'**
  String get pluginInstall;

  /// No description provided for @pluginInstalled.
  ///
  /// In zh, this message translates to:
  /// **'已安装'**
  String get pluginInstalled;

  /// No description provided for @pluginOpen.
  ///
  /// In zh, this message translates to:
  /// **'打开'**
  String get pluginOpen;

  /// No description provided for @pluginStartPractice.
  ///
  /// In zh, this message translates to:
  /// **'开始练'**
  String get pluginStartPractice;

  /// No description provided for @pluginUninstall.
  ///
  /// In zh, this message translates to:
  /// **'卸载'**
  String get pluginUninstall;

  /// No description provided for @pluginUninstallTitle.
  ///
  /// In zh, this message translates to:
  /// **'卸载 {name}'**
  String pluginUninstallTitle(String name);

  /// No description provided for @pluginUninstallConfirm.
  ///
  /// In zh, this message translates to:
  /// **'卸载后，这个插件为你保存的数据会被删除'**
  String get pluginUninstallConfirm;

  /// No description provided for @pluginUninstallConfirmPlan.
  ///
  /// In zh, this message translates to:
  /// **'卸载后不会删除已经排好的任务，之后按普通目标继续排'**
  String get pluginUninstallConfirmPlan;

  /// No description provided for @pluginNeedsAccount.
  ///
  /// In zh, this message translates to:
  /// **'需要连接账号'**
  String get pluginNeedsAccount;

  /// No description provided for @pluginKindPlan.
  ///
  /// In zh, this message translates to:
  /// **'方案'**
  String get pluginKindPlan;

  /// No description provided for @pluginDataLocation.
  ///
  /// In zh, this message translates to:
  /// **'数据存在哪'**
  String get pluginDataLocation;

  /// No description provided for @pluginWillDo.
  ///
  /// In zh, this message translates to:
  /// **'它会'**
  String get pluginWillDo;

  /// No description provided for @pluginCannotDo.
  ///
  /// In zh, this message translates to:
  /// **'它碰不到'**
  String get pluginCannotDo;

  /// No description provided for @pluginDailyCardLabel.
  ///
  /// In zh, this message translates to:
  /// **'每日卡片'**
  String get pluginDailyCardLabel;

  /// No description provided for @pluginOpenPlugin.
  ///
  /// In zh, this message translates to:
  /// **'打开插件'**
  String get pluginOpenPlugin;

  /// No description provided for @pluginChartEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没记'**
  String get pluginChartEmpty;

  /// No description provided for @pluginChartDone.
  ///
  /// In zh, this message translates to:
  /// **'做了'**
  String get pluginChartDone;

  /// No description provided for @pluginChartNotDone.
  ///
  /// In zh, this message translates to:
  /// **'没做'**
  String get pluginChartNotDone;

  /// No description provided for @linkOpenFailed.
  ///
  /// In zh, this message translates to:
  /// **'打不开这个链接'**
  String get linkOpenFailed;

  /// No description provided for @pluginConnect.
  ///
  /// In zh, this message translates to:
  /// **'同意并连接{service}'**
  String pluginConnect(String service);

  /// No description provided for @pluginConnected.
  ///
  /// In zh, this message translates to:
  /// **'已连接{service}'**
  String pluginConnected(String service);

  /// No description provided for @pluginKeyHowTo.
  ///
  /// In zh, this message translates to:
  /// **'怎么拿到密钥'**
  String get pluginKeyHowTo;

  /// No description provided for @pluginKeyOpenPage.
  ///
  /// In zh, this message translates to:
  /// **'打开{service}取密钥的页面'**
  String pluginKeyOpenPage(String service);

  /// No description provided for @pluginKeyHint.
  ///
  /// In zh, this message translates to:
  /// **'密钥只在这一页填，不要发到聊天里。它会加密保存，断开连接就删掉。'**
  String get pluginKeyHint;

  /// No description provided for @pluginKeyRefreshFailed.
  ///
  /// In zh, this message translates to:
  /// **'密钥已保存，但状态没刷新出来，请稍后重新打开这一页。'**
  String get pluginKeyRefreshFailed;

  /// No description provided for @pluginDisconnect.
  ///
  /// In zh, this message translates to:
  /// **'断开连接'**
  String get pluginDisconnect;

  /// No description provided for @pluginDisconnectConfirm.
  ///
  /// In zh, this message translates to:
  /// **'断开后秘书不能再读写你在{service}里的内容，已经存进去的不会被删除。要彻底取消授权，请到{service}里操作。'**
  String pluginDisconnectConfirm(String service);

  /// No description provided for @pluginNeedsReauthWarning.
  ///
  /// In zh, this message translates to:
  /// **'授权已失效，需要重新连接{service}'**
  String pluginNeedsReauthWarning(String service);

  /// No description provided for @pluginStatusConnected.
  ///
  /// In zh, this message translates to:
  /// **'已连接'**
  String get pluginStatusConnected;

  /// No description provided for @pluginStatusNotConnected.
  ///
  /// In zh, this message translates to:
  /// **'未连接'**
  String get pluginStatusNotConnected;

  /// No description provided for @pluginStatusNeedsReauth.
  ///
  /// In zh, this message translates to:
  /// **'需要重新连接'**
  String get pluginStatusNeedsReauth;

  /// No description provided for @pluginBuilderNew.
  ///
  /// In zh, this message translates to:
  /// **'新建插件'**
  String get pluginBuilderNew;

  /// No description provided for @pluginTagMine.
  ///
  /// In zh, this message translates to:
  /// **'我建的'**
  String get pluginTagMine;

  /// No description provided for @pluginTagNeedsFix.
  ///
  /// In zh, this message translates to:
  /// **'需要修改'**
  String get pluginTagNeedsFix;

  /// No description provided for @pluginEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get pluginEdit;

  /// No description provided for @pluginDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get pluginDelete;

  /// No description provided for @pluginDeleteConfirm.
  ///
  /// In zh, this message translates to:
  /// **'删除后，这个插件和它记下的内容都会删除'**
  String get pluginDeleteConfirm;

  /// No description provided for @pluginDeletePlanNote.
  ///
  /// In zh, this message translates to:
  /// **'已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声'**
  String get pluginDeletePlanNote;

  /// No description provided for @pluginBuilderTitleNew.
  ///
  /// In zh, this message translates to:
  /// **'新建插件'**
  String get pluginBuilderTitleNew;

  /// No description provided for @pluginBuilderTitleEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑插件'**
  String get pluginBuilderTitleEdit;

  /// No description provided for @pluginBuilderPrev.
  ///
  /// In zh, this message translates to:
  /// **'上一步'**
  String get pluginBuilderPrev;

  /// No description provided for @pluginBuilderNext.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get pluginBuilderNext;

  /// No description provided for @pluginBuilderSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get pluginBuilderSave;

  /// No description provided for @pluginBuilderSaving.
  ///
  /// In zh, this message translates to:
  /// **'正在保存…'**
  String get pluginBuilderSaving;

  /// No description provided for @pluginBuilderPurposeTitle.
  ///
  /// In zh, this message translates to:
  /// **'你想让它帮你做什么？'**
  String get pluginBuilderPurposeTitle;

  /// No description provided for @pluginBuilderFirstStep.
  ///
  /// In zh, this message translates to:
  /// **'第 1 步'**
  String get pluginBuilderFirstStep;

  /// No description provided for @pluginBuilderResultTitle.
  ///
  /// In zh, this message translates to:
  /// **'建好以后是这样'**
  String get pluginBuilderResultTitle;

  /// No description provided for @pluginBuilderMore.
  ///
  /// In zh, this message translates to:
  /// **'更多设置'**
  String get pluginBuilderMore;

  /// No description provided for @pluginBuilderPartBasics.
  ///
  /// In zh, this message translates to:
  /// **'名字和图标'**
  String get pluginBuilderPartBasics;

  /// No description provided for @pluginBuilderPartSaves.
  ///
  /// In zh, this message translates to:
  /// **'要记的'**
  String get pluginBuilderPartSaves;

  /// No description provided for @pluginBuilderSavesYes.
  ///
  /// In zh, this message translates to:
  /// **'要记东西'**
  String get pluginBuilderSavesYes;

  /// No description provided for @pluginBuilderSavesNo.
  ///
  /// In zh, this message translates to:
  /// **'不记东西'**
  String get pluginBuilderSavesNo;

  /// No description provided for @pluginBuilderUsesSaves.
  ///
  /// In zh, this message translates to:
  /// **'这一项要用到记下的东西'**
  String get pluginBuilderUsesSaves;

  /// No description provided for @pluginBuilderPartDoes.
  ///
  /// In zh, this message translates to:
  /// **'秘书会做什么'**
  String get pluginBuilderPartDoes;

  /// No description provided for @pluginBuilderDoesSave.
  ///
  /// In zh, this message translates to:
  /// **'记一条'**
  String get pluginBuilderDoesSave;

  /// No description provided for @pluginBuilderDoesRecent.
  ///
  /// In zh, this message translates to:
  /// **'告诉我最近的'**
  String get pluginBuilderDoesRecent;

  /// No description provided for @pluginBuilderDoesWrite.
  ///
  /// In zh, this message translates to:
  /// **'按我的要求写'**
  String get pluginBuilderDoesWrite;

  /// No description provided for @pluginBuilderDoesPlan.
  ///
  /// In zh, this message translates to:
  /// **'整理成任务'**
  String get pluginBuilderDoesPlan;

  /// No description provided for @pluginBuilderAddDoes.
  ///
  /// In zh, this message translates to:
  /// **'＋ 再加一项（最多 {max} 项）'**
  String pluginBuilderAddDoes(int max);

  /// No description provided for @pluginBuilderWithRecent.
  ///
  /// In zh, this message translates to:
  /// **'带上最近 {days} 天记过的'**
  String pluginBuilderWithRecent(int days);

  /// No description provided for @pluginBuilderSayHint.
  ///
  /// In zh, this message translates to:
  /// **'你会怎么说'**
  String get pluginBuilderSayHint;

  /// No description provided for @pluginBuilderWithStored.
  ///
  /// In zh, this message translates to:
  /// **'带上存着的全部内容'**
  String get pluginBuilderWithStored;

  /// No description provided for @pluginBuilderPartDaily.
  ///
  /// In zh, this message translates to:
  /// **'每天给我一张'**
  String get pluginBuilderPartDaily;

  /// No description provided for @pluginBuilderCardNone.
  ///
  /// In zh, this message translates to:
  /// **'不给'**
  String get pluginBuilderCardNone;

  /// No description provided for @pluginBuilderCardSummary.
  ///
  /// In zh, this message translates to:
  /// **'昨天和这周的数'**
  String get pluginBuilderCardSummary;

  /// No description provided for @pluginBuilderCardOwn.
  ///
  /// In zh, this message translates to:
  /// **'我写好的一批'**
  String get pluginBuilderCardOwn;

  /// No description provided for @pluginBuilderCardAi.
  ///
  /// In zh, this message translates to:
  /// **'AI 每天现写'**
  String get pluginBuilderCardAi;

  /// No description provided for @pluginBuilderPartPage.
  ///
  /// In zh, this message translates to:
  /// **'点开插件看到什么'**
  String get pluginBuilderPartPage;

  /// No description provided for @pluginBuilderSeeSaved.
  ///
  /// In zh, this message translates to:
  /// **'记过的内容'**
  String get pluginBuilderSeeSaved;

  /// No description provided for @pluginBuilderSeeLines.
  ///
  /// In zh, this message translates to:
  /// **'我写好的内容'**
  String get pluginBuilderSeeLines;

  /// No description provided for @pluginBuilderSeeText.
  ///
  /// In zh, this message translates to:
  /// **'一段说明'**
  String get pluginBuilderSeeText;

  /// No description provided for @pluginBuilderSeeIntro.
  ///
  /// In zh, this message translates to:
  /// **'只有简介'**
  String get pluginBuilderSeeIntro;

  /// No description provided for @pluginBuilderPageTextHint.
  ///
  /// In zh, this message translates to:
  /// **'写给自己看的说明'**
  String get pluginBuilderPageTextHint;

  /// No description provided for @pluginBuilderFix.
  ///
  /// In zh, this message translates to:
  /// **'去改'**
  String get pluginBuilderFix;

  /// No description provided for @pluginBuilderSceneChat.
  ///
  /// In zh, this message translates to:
  /// **'平时聊天时'**
  String get pluginBuilderSceneChat;

  /// No description provided for @pluginBuilderSceneStore.
  ///
  /// In zh, this message translates to:
  /// **'想到一件事时'**
  String get pluginBuilderSceneStore;

  /// No description provided for @pluginBuilderSceneDaily.
  ///
  /// In zh, this message translates to:
  /// **'每天第一次打开聊天时'**
  String get pluginBuilderSceneDaily;

  /// No description provided for @pluginBuilderSceneDailyNote.
  ///
  /// In zh, this message translates to:
  /// **'今天没看到的话，从明天开始'**
  String get pluginBuilderSceneDailyNote;

  /// No description provided for @pluginBuilderScenePageLog.
  ///
  /// In zh, this message translates to:
  /// **'想翻以前的记录时'**
  String get pluginBuilderScenePageLog;

  /// No description provided for @pluginBuilderScenePageInbox.
  ///
  /// In zh, this message translates to:
  /// **'想看还有什么没安排时'**
  String get pluginBuilderScenePageInbox;

  /// No description provided for @pluginBuilderScenePageLines.
  ///
  /// In zh, this message translates to:
  /// **'想看全部内容时'**
  String get pluginBuilderScenePageLines;

  /// No description provided for @pluginBuilderScenePageOther.
  ///
  /// In zh, this message translates to:
  /// **'点开插件时'**
  String get pluginBuilderScenePageOther;

  /// No description provided for @pluginBuilderScenePageNote.
  ///
  /// In zh, this message translates to:
  /// **'点聊天页左上角的按钮，再点\"{name}\"'**
  String pluginBuilderScenePageNote(String name);

  /// No description provided for @pluginBuilderSceneOrganize.
  ///
  /// In zh, this message translates to:
  /// **'想安排时'**
  String get pluginBuilderSceneOrganize;

  /// No description provided for @pluginBuilderAlsoAsk.
  ///
  /// In zh, this message translates to:
  /// **'也可以问\"{text}\"'**
  String pluginBuilderAlsoAsk(String text);

  /// No description provided for @pluginBuilderSayWith.
  ///
  /// In zh, this message translates to:
  /// **'{say}：{material}'**
  String pluginBuilderSayWith(String say, String material);

  /// No description provided for @pluginBuilderDone.
  ///
  /// In zh, this message translates to:
  /// **'改好了'**
  String get pluginBuilderDone;

  /// No description provided for @pluginBuilderExamplesHint.
  ///
  /// In zh, this message translates to:
  /// **'点一个现成的，改改就行'**
  String get pluginBuilderExamplesHint;

  /// No description provided for @pluginBuilderReady.
  ///
  /// In zh, this message translates to:
  /// **'图标、颜色、简介已经配好'**
  String get pluginBuilderReady;

  /// No description provided for @pluginBuilderChange.
  ///
  /// In zh, this message translates to:
  /// **'改'**
  String get pluginBuilderChange;

  /// No description provided for @pluginBuilderCollapse.
  ///
  /// In zh, this message translates to:
  /// **'收起'**
  String get pluginBuilderCollapse;

  /// No description provided for @pluginBuilderFieldsTitle.
  ///
  /// In zh, this message translates to:
  /// **'每次记什么'**
  String get pluginBuilderFieldsTitle;

  /// No description provided for @pluginBuilderFieldHint.
  ///
  /// In zh, this message translates to:
  /// **'比如：个数'**
  String get pluginBuilderFieldHint;

  /// No description provided for @pluginBuilderFieldHintText.
  ///
  /// In zh, this message translates to:
  /// **'比如：想法'**
  String get pluginBuilderFieldHintText;

  /// No description provided for @pluginBuilderFieldHintBoolean.
  ///
  /// In zh, this message translates to:
  /// **'比如：早起'**
  String get pluginBuilderFieldHintBoolean;

  /// No description provided for @pluginBuilderFieldHintChoice.
  ///
  /// In zh, this message translates to:
  /// **'比如：花在哪'**
  String get pluginBuilderFieldHintChoice;

  /// No description provided for @pluginBuilderUnitHint.
  ///
  /// In zh, this message translates to:
  /// **'单位，可以不写'**
  String get pluginBuilderUnitHint;

  /// No description provided for @pluginBuilderOptionsHint.
  ///
  /// In zh, this message translates to:
  /// **'选项，用逗号分开'**
  String get pluginBuilderOptionsHint;

  /// No description provided for @pluginBuilderAggSum.
  ///
  /// In zh, this message translates to:
  /// **'加起来'**
  String get pluginBuilderAggSum;

  /// No description provided for @pluginBuilderAggLatest.
  ///
  /// In zh, this message translates to:
  /// **'只看最近一次'**
  String get pluginBuilderAggLatest;

  /// No description provided for @pluginBuilderAddItem.
  ///
  /// In zh, this message translates to:
  /// **'＋ 再记一项（最多 {max} 项）'**
  String pluginBuilderAddItem(int max);

  /// No description provided for @pluginBuilderTalkTitle.
  ///
  /// In zh, this message translates to:
  /// **'你会怎么跟秘书说？'**
  String get pluginBuilderTalkTitle;

  /// No description provided for @pluginBuilderSaySave.
  ///
  /// In zh, this message translates to:
  /// **'记的时候'**
  String get pluginBuilderSaySave;

  /// No description provided for @pluginBuilderSayAsk.
  ///
  /// In zh, this message translates to:
  /// **'问的时候'**
  String get pluginBuilderSayAsk;

  /// No description provided for @pluginBuilderTalkHint.
  ///
  /// In zh, this message translates to:
  /// **'替你写好了，改成你平时的说法就行。说类似的话它也听得懂'**
  String get pluginBuilderTalkHint;

  /// No description provided for @pluginBuilderTalkOld.
  ///
  /// In zh, this message translates to:
  /// **'以前设好的还在用。写一句平时的说法，就改成听这句'**
  String get pluginBuilderTalkOld;

  /// No description provided for @pluginBuilderSayStore.
  ///
  /// In zh, this message translates to:
  /// **'想到一件事时，说'**
  String get pluginBuilderSayStore;

  /// No description provided for @pluginBuilderSayPlan.
  ///
  /// In zh, this message translates to:
  /// **'想安排时，说'**
  String get pluginBuilderSayPlan;

  /// No description provided for @pluginBuilderInboxHint.
  ///
  /// In zh, this message translates to:
  /// **'都替你写好了，不想改就直接下一步'**
  String get pluginBuilderInboxHint;

  /// No description provided for @pluginBuilderGlanceTitle.
  ///
  /// In zh, this message translates to:
  /// **'每天要不要看一眼？'**
  String get pluginBuilderGlanceTitle;

  /// No description provided for @pluginBuilderGlance.
  ///
  /// In zh, this message translates to:
  /// **'每天第一次打开聊天时，告诉我昨天和这周的数'**
  String get pluginBuilderGlance;

  /// No description provided for @pluginBuilderSourceTitle.
  ///
  /// In zh, this message translates to:
  /// **'每天的内容从哪来？'**
  String get pluginBuilderSourceTitle;

  /// No description provided for @pluginBuilderSourceOwn.
  ///
  /// In zh, this message translates to:
  /// **'我自己写好一批'**
  String get pluginBuilderSourceOwn;

  /// No description provided for @pluginBuilderSourceOwnHint.
  ///
  /// In zh, this message translates to:
  /// **'每天出一条，出完从头再来。不扣点'**
  String get pluginBuilderSourceOwnHint;

  /// No description provided for @pluginBuilderSourceAi.
  ///
  /// In zh, this message translates to:
  /// **'让 AI 每天现写'**
  String get pluginBuilderSourceAi;

  /// No description provided for @pluginBuilderSourceAiHint.
  ///
  /// In zh, this message translates to:
  /// **'你说清楚要什么，它每天写一条新的。每天约 1 点'**
  String get pluginBuilderSourceAiHint;

  /// No description provided for @pluginBuilderLinesTitle.
  ///
  /// In zh, this message translates to:
  /// **'把内容写进来'**
  String get pluginBuilderLinesTitle;

  /// No description provided for @pluginBuilderLinesHint.
  ///
  /// In zh, this message translates to:
  /// **'一行一条'**
  String get pluginBuilderLinesHint;

  /// No description provided for @pluginBuilderLinesCount.
  ///
  /// In zh, this message translates to:
  /// **'一行一条。写了 {count} 条，够 {count} 天'**
  String pluginBuilderLinesCount(int count);

  /// No description provided for @pluginBuilderOrderTitle.
  ///
  /// In zh, this message translates to:
  /// **'怎么出'**
  String get pluginBuilderOrderTitle;

  /// No description provided for @pluginBuilderOrderShuffled.
  ///
  /// In zh, this message translates to:
  /// **'打乱'**
  String get pluginBuilderOrderShuffled;

  /// No description provided for @pluginBuilderRequestTitle.
  ///
  /// In zh, this message translates to:
  /// **'你想让它写什么？'**
  String get pluginBuilderRequestTitle;

  /// No description provided for @pluginBuilderRequestHint.
  ///
  /// In zh, this message translates to:
  /// **'比如：写一句给上班族打气的话，30 个字以内'**
  String get pluginBuilderRequestHint;

  /// No description provided for @pluginBuilderRequestDailyNote.
  ///
  /// In zh, this message translates to:
  /// **'{count}/{max}，每天按这个写，不和前几天重复'**
  String pluginBuilderRequestDailyNote(int count, int max);

  /// No description provided for @pluginBuilderRequestLabel.
  ///
  /// In zh, this message translates to:
  /// **'你的要求'**
  String get pluginBuilderRequestLabel;

  /// No description provided for @pluginBuilderRequestNote.
  ///
  /// In zh, this message translates to:
  /// **'{count}/{max}，以后每次都按这个写'**
  String pluginBuilderRequestNote(int count, int max);

  /// No description provided for @pluginBuilderTryTitle.
  ///
  /// In zh, this message translates to:
  /// **'先试一次？（可以跳过）'**
  String get pluginBuilderTryTitle;

  /// No description provided for @pluginBuilderTry.
  ///
  /// In zh, this message translates to:
  /// **'试写一次（约 1 点）'**
  String get pluginBuilderTry;

  /// No description provided for @pluginBuilderTrying.
  ///
  /// In zh, this message translates to:
  /// **'正在写…'**
  String get pluginBuilderTrying;

  /// No description provided for @pluginBuilderTryAgain.
  ///
  /// In zh, this message translates to:
  /// **'不满意就回上一步改要求，再试一次'**
  String get pluginBuilderTryAgain;

  /// No description provided for @pluginBuilderTryAgainHere.
  ///
  /// In zh, this message translates to:
  /// **'不满意就改改要求，再试一次'**
  String get pluginBuilderTryAgainHere;

  /// No description provided for @pluginBuilderMaterialHint.
  ///
  /// In zh, this message translates to:
  /// **'给它一段内容，比如这周做了什么'**
  String get pluginBuilderMaterialHint;

  /// No description provided for @pluginBuilderCantCreate.
  ///
  /// In zh, this message translates to:
  /// **'你还不能新建插件'**
  String get pluginBuilderCantCreate;

  /// No description provided for @pluginBuilderFull.
  ///
  /// In zh, this message translates to:
  /// **'最多建 {max} 个插件，先删掉一个再来'**
  String pluginBuilderFull(int max);

  /// No description provided for @pluginBuilderMissing.
  ///
  /// In zh, this message translates to:
  /// **'还差：{items}'**
  String pluginBuilderMissing(String items);

  /// No description provided for @pluginBuilderNeedName.
  ///
  /// In zh, this message translates to:
  /// **'写一下名字'**
  String get pluginBuilderNeedName;

  /// No description provided for @pluginBuilderNeedGlyph.
  ///
  /// In zh, this message translates to:
  /// **'图标上的字'**
  String get pluginBuilderNeedGlyph;

  /// No description provided for @pluginBuilderNeedIntro.
  ///
  /// In zh, this message translates to:
  /// **'写一句简介'**
  String get pluginBuilderNeedIntro;

  /// No description provided for @pluginBuilderNeedFields.
  ///
  /// In zh, this message translates to:
  /// **'写一下每次记什么'**
  String get pluginBuilderNeedFields;

  /// No description provided for @pluginBuilderNeedSaves.
  ///
  /// In zh, this message translates to:
  /// **'选上\"要记东西\"，或者去掉要用到它的几项'**
  String get pluginBuilderNeedSaves;

  /// No description provided for @pluginBuilderNeedOptions.
  ///
  /// In zh, this message translates to:
  /// **'写几个选项'**
  String get pluginBuilderNeedOptions;

  /// No description provided for @pluginBuilderNeedTalk.
  ///
  /// In zh, this message translates to:
  /// **'写一句你会怎么说'**
  String get pluginBuilderNeedTalk;

  /// No description provided for @pluginBuilderNeedRequest.
  ///
  /// In zh, this message translates to:
  /// **'写一句要求'**
  String get pluginBuilderNeedRequest;

  /// No description provided for @pluginBuilderNeedLines.
  ///
  /// In zh, this message translates to:
  /// **'至少写一条内容'**
  String get pluginBuilderNeedLines;

  /// No description provided for @pluginBuilderNeedPageText.
  ///
  /// In zh, this message translates to:
  /// **'写一段说明'**
  String get pluginBuilderNeedPageText;

  /// No description provided for @pluginBuilderNeedAnything.
  ///
  /// In zh, this message translates to:
  /// **'至少选一样它要做的事'**
  String get pluginBuilderNeedAnything;

  /// No description provided for @pluginBuilderDuplicate.
  ///
  /// In zh, this message translates to:
  /// **'和别的重名了'**
  String get pluginBuilderDuplicate;

  /// No description provided for @pluginBuilderTooManyItems.
  ///
  /// In zh, this message translates to:
  /// **'每次最多记 {max} 项'**
  String pluginBuilderTooManyItems(int max);

  /// No description provided for @pluginBuilderTooManyDoes.
  ///
  /// In zh, this message translates to:
  /// **'秘书最多做 {max} 件事'**
  String pluginBuilderTooManyDoes(int max);

  /// No description provided for @pluginBuilderWhenTooLong.
  ///
  /// In zh, this message translates to:
  /// **'有一项以前写的\"什么时候用\"太长了，改一下\"你会怎么说\"就好'**
  String get pluginBuilderWhenTooLong;

  /// No description provided for @pluginBuilderTooFewOptions.
  ///
  /// In zh, this message translates to:
  /// **'至少写两个选项'**
  String get pluginBuilderTooFewOptions;

  /// No description provided for @pluginBuilderOptionDuplicate.
  ///
  /// In zh, this message translates to:
  /// **'有两个选项一样'**
  String get pluginBuilderOptionDuplicate;

  /// No description provided for @pluginBuilderOptionLocked.
  ///
  /// In zh, this message translates to:
  /// **'已经有记录，原来的选项不能删改，只能加'**
  String get pluginBuilderOptionLocked;

  /// No description provided for @pluginBuilderLineTooLong.
  ///
  /// In zh, this message translates to:
  /// **'第 {n} 条太长了，最多 {max} 个字'**
  String pluginBuilderLineTooLong(int n, int max);

  /// No description provided for @pluginBuilderPageNeedsLines.
  ///
  /// In zh, this message translates to:
  /// **'每天那张用你写好的内容时，这里才看得到'**
  String get pluginBuilderPageNeedsLines;

  /// No description provided for @pluginBuilderAutoIntroLog.
  ///
  /// In zh, this message translates to:
  /// **'说一句，就记下{item}'**
  String pluginBuilderAutoIntroLog(String item);

  /// No description provided for @pluginBuilderAutoIntroLogEmpty.
  ///
  /// In zh, this message translates to:
  /// **'说一句，就记下'**
  String get pluginBuilderAutoIntroLogEmpty;

  /// No description provided for @pluginBuilderAutoIntroDaily.
  ///
  /// In zh, this message translates to:
  /// **'每天给你一条'**
  String get pluginBuilderAutoIntroDaily;

  /// No description provided for @pluginBuilderAutoIntroDailyAi.
  ///
  /// In zh, this message translates to:
  /// **'每天由 AI 写一条'**
  String get pluginBuilderAutoIntroDailyAi;

  /// No description provided for @pluginBuilderAutoIntroWrite.
  ///
  /// In zh, this message translates to:
  /// **'按你的要求写，写好直接用'**
  String get pluginBuilderAutoIntroWrite;

  /// No description provided for @pluginBuilderAutoIntroInbox.
  ///
  /// In zh, this message translates to:
  /// **'先存着，有空再安排'**
  String get pluginBuilderAutoIntroInbox;

  /// No description provided for @pluginBuilderAutoSayText.
  ///
  /// In zh, this message translates to:
  /// **'记一下{item}'**
  String pluginBuilderAutoSayText(String item);

  /// No description provided for @pluginBuilderAutoSayNumber.
  ///
  /// In zh, this message translates to:
  /// **'记一下{item} 10{unit}'**
  String pluginBuilderAutoSayNumber(String item, String unit);

  /// No description provided for @pluginBuilderAutoSayBoolean.
  ///
  /// In zh, this message translates to:
  /// **'记一下，{item}了'**
  String pluginBuilderAutoSayBoolean(String item);

  /// No description provided for @pluginBuilderAutoSayChoice.
  ///
  /// In zh, this message translates to:
  /// **'记一下{item}：{option}'**
  String pluginBuilderAutoSayChoice(String item, String option);

  /// No description provided for @pluginBuilderAutoAsk.
  ///
  /// In zh, this message translates to:
  /// **'最近{name}怎么样'**
  String pluginBuilderAutoAsk(String name);

  /// No description provided for @pluginBuilderName.
  ///
  /// In zh, this message translates to:
  /// **'名字'**
  String get pluginBuilderName;

  /// No description provided for @pluginBuilderIntro.
  ///
  /// In zh, this message translates to:
  /// **'一句话简介'**
  String get pluginBuilderIntro;

  /// No description provided for @pluginBuilderGlyph.
  ///
  /// In zh, this message translates to:
  /// **'图标上的字'**
  String get pluginBuilderGlyph;

  /// No description provided for @pluginBuilderColor.
  ///
  /// In zh, this message translates to:
  /// **'颜色'**
  String get pluginBuilderColor;

  /// No description provided for @pluginBuilderColorN.
  ///
  /// In zh, this message translates to:
  /// **'第 {n} 种颜色'**
  String pluginBuilderColorN(int n);

  /// No description provided for @pluginBuilderTooLong.
  ///
  /// In zh, this message translates to:
  /// **'最多 {max} 个字'**
  String pluginBuilderTooLong(int max);

  /// No description provided for @pluginBuilderFieldText.
  ///
  /// In zh, this message translates to:
  /// **'文字'**
  String get pluginBuilderFieldText;

  /// No description provided for @pluginBuilderFieldNumber.
  ///
  /// In zh, this message translates to:
  /// **'数字'**
  String get pluginBuilderFieldNumber;

  /// No description provided for @pluginBuilderFieldBoolean.
  ///
  /// In zh, this message translates to:
  /// **'是/否'**
  String get pluginBuilderFieldBoolean;

  /// No description provided for @pluginBuilderFieldChoice.
  ///
  /// In zh, this message translates to:
  /// **'选项'**
  String get pluginBuilderFieldChoice;

  /// No description provided for @pluginBuilderPoolOrderSequential.
  ///
  /// In zh, this message translates to:
  /// **'按顺序'**
  String get pluginBuilderPoolOrderSequential;

  /// No description provided for @pluginBuilderTooManyOptions.
  ///
  /// In zh, this message translates to:
  /// **'最多 {max} 个选项'**
  String pluginBuilderTooManyOptions(int max);

  /// No description provided for @pluginBuilderOptionTooLong.
  ///
  /// In zh, this message translates to:
  /// **'每个选项最多 {max} 个字'**
  String pluginBuilderOptionTooLong(int max);

  /// No description provided for @pluginBuilderTooManyPool.
  ///
  /// In zh, this message translates to:
  /// **'最多 {max} 条'**
  String pluginBuilderTooManyPool(int max);

  /// No description provided for @pluginAskTitle.
  ///
  /// In zh, this message translates to:
  /// **'提醒'**
  String get pluginAskTitle;

  /// No description provided for @pluginAskHint.
  ///
  /// In zh, this message translates to:
  /// **'回一句就行'**
  String get pluginAskHint;

  /// No description provided for @pluginAskGone.
  ///
  /// In zh, this message translates to:
  /// **'没找到这个提醒，插件可能已经卸载或者改过了'**
  String get pluginAskGone;

  /// No description provided for @pluginBuilderNeedRemindTime.
  ///
  /// In zh, this message translates to:
  /// **'加一个时间'**
  String get pluginBuilderNeedRemindTime;

  /// No description provided for @pluginBuilderNeedRemindDay.
  ///
  /// In zh, this message translates to:
  /// **'选一下哪几天'**
  String get pluginBuilderNeedRemindDay;

  /// No description provided for @pluginBuilderNeedRemindText.
  ///
  /// In zh, this message translates to:
  /// **'写一句到时候说什么'**
  String get pluginBuilderNeedRemindText;

  /// No description provided for @pluginBuilderTooManyTimes.
  ///
  /// In zh, this message translates to:
  /// **'最多 {max} 个时间'**
  String pluginBuilderTooManyTimes(int max);

  /// No description provided for @pluginBuilderAutoIntroRemind.
  ///
  /// In zh, this message translates to:
  /// **'到点叫你一声'**
  String get pluginBuilderAutoIntroRemind;

  /// No description provided for @pluginBuilderAutoRemindNumber.
  ///
  /// In zh, this message translates to:
  /// **'今天{item}多少？'**
  String pluginBuilderAutoRemindNumber(String item);

  /// No description provided for @pluginBuilderAutoRemindBoolean.
  ///
  /// In zh, this message translates to:
  /// **'今天{item}了吗？'**
  String pluginBuilderAutoRemindBoolean(String item);

  /// No description provided for @pluginBuilderAutoRemind.
  ///
  /// In zh, this message translates to:
  /// **'该记{name}了，说一句就行'**
  String pluginBuilderAutoRemind(String name);

  /// No description provided for @pluginBuilderRemindTitle.
  ///
  /// In zh, this message translates to:
  /// **'要不要到点提醒你？'**
  String get pluginBuilderRemindTitle;

  /// No description provided for @pluginBuilderRemindSave.
  ///
  /// In zh, this message translates to:
  /// **'到点提醒我记'**
  String get pluginBuilderRemindSave;

  /// No description provided for @pluginBuilderRemindLater.
  ///
  /// In zh, this message translates to:
  /// **'不想要就关着，建好以后也能再加'**
  String get pluginBuilderRemindLater;

  /// No description provided for @pluginBuilderRemindTimes.
  ///
  /// In zh, this message translates to:
  /// **'几点'**
  String get pluginBuilderRemindTimes;

  /// No description provided for @pluginBuilderRemindAddTime.
  ///
  /// In zh, this message translates to:
  /// **'＋ 再加一个时间'**
  String get pluginBuilderRemindAddTime;

  /// No description provided for @pluginBuilderRemindDays.
  ///
  /// In zh, this message translates to:
  /// **'哪几天'**
  String get pluginBuilderRemindDays;

  /// No description provided for @pluginBuilderRemindEveryDay.
  ///
  /// In zh, this message translates to:
  /// **'每天'**
  String get pluginBuilderRemindEveryDay;

  /// No description provided for @pluginBuilderRemindWorkdays.
  ///
  /// In zh, this message translates to:
  /// **'工作日'**
  String get pluginBuilderRemindWorkdays;

  /// No description provided for @pluginBuilderRemindCustom.
  ///
  /// In zh, this message translates to:
  /// **'自己选'**
  String get pluginBuilderRemindCustom;

  /// No description provided for @pluginBuilderRemindDayNames.
  ///
  /// In zh, this message translates to:
  /// **'一 二 三 四 五 六 日'**
  String get pluginBuilderRemindDayNames;

  /// No description provided for @pluginBuilderRemindText.
  ///
  /// In zh, this message translates to:
  /// **'到时候说'**
  String get pluginBuilderRemindText;

  /// No description provided for @pluginBuilderRemindPreview.
  ///
  /// In zh, this message translates to:
  /// **'到时候手机上会显示'**
  String get pluginBuilderRemindPreview;

  /// No description provided for @pluginBuilderRemindNow.
  ///
  /// In zh, this message translates to:
  /// **'现在'**
  String get pluginBuilderRemindNow;

  /// No description provided for @pluginBuilderRemindCaution.
  ///
  /// In zh, this message translates to:
  /// **'有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药'**
  String get pluginBuilderRemindCaution;

  /// No description provided for @pluginReminderNoAccess.
  ///
  /// In zh, this message translates to:
  /// **'没有通知权限，这台手机到点不会响'**
  String get pluginReminderNoAccess;

  /// No description provided for @pluginReminderAllow.
  ///
  /// In zh, this message translates to:
  /// **'去开启'**
  String get pluginReminderAllow;

  /// No description provided for @pluginReminderTestAccount.
  ///
  /// In zh, this message translates to:
  /// **'测试账户不发通知'**
  String get pluginReminderTestAccount;

  /// No description provided for @pluginBuilderRemindTimeTitle.
  ///
  /// In zh, this message translates to:
  /// **'什么时候叫你？'**
  String get pluginBuilderRemindTimeTitle;

  /// No description provided for @pluginBuilderPartRemind.
  ///
  /// In zh, this message translates to:
  /// **'到点提醒'**
  String get pluginBuilderPartRemind;

  /// No description provided for @pluginBuilderRemindMe.
  ///
  /// In zh, this message translates to:
  /// **'到点提醒我'**
  String get pluginBuilderRemindMe;

  /// No description provided for @pluginBuilderSceneRemind.
  ///
  /// In zh, this message translates to:
  /// **'到点提醒你时'**
  String get pluginBuilderSceneRemind;

  /// No description provided for @pluginBuilderSceneRemindNote.
  ///
  /// In zh, this message translates to:
  /// **'点开，回一句就行'**
  String get pluginBuilderSceneRemindNote;

  /// No description provided for @pluginBuilderPlanTitle.
  ///
  /// In zh, this message translates to:
  /// **'你想练什么？'**
  String get pluginBuilderPlanTitle;

  /// No description provided for @pluginBuilderPlanHint.
  ///
  /// In zh, this message translates to:
  /// **'想练什么、现在什么水平、一周能练几次'**
  String get pluginBuilderPlanHint;

  /// No description provided for @pluginBuilderPlanDraft.
  ///
  /// In zh, this message translates to:
  /// **'让 AI 起草计划（约 1 点）'**
  String get pluginBuilderPlanDraft;

  /// No description provided for @pluginBuilderPlanDrafting.
  ///
  /// In zh, this message translates to:
  /// **'正在起草，要等一会儿…'**
  String get pluginBuilderPlanDrafting;

  /// No description provided for @pluginBuilderPlanRedraft.
  ///
  /// In zh, this message translates to:
  /// **'重新起草（约 1 点），会换掉现在这份'**
  String get pluginBuilderPlanRedraft;

  /// No description provided for @pluginBuilderPlanOwn.
  ///
  /// In zh, this message translates to:
  /// **'也可以自己一项一项写'**
  String get pluginBuilderPlanOwn;

  /// No description provided for @pluginBuilderNeedPlan.
  ///
  /// In zh, this message translates to:
  /// **'让 AI 起草，或者自己写'**
  String get pluginBuilderNeedPlan;

  /// No description provided for @pluginBuilderPlanLook.
  ///
  /// In zh, this message translates to:
  /// **'看看这份计划'**
  String get pluginBuilderPlanLook;

  /// No description provided for @pluginBuilderPlanWeeks.
  ///
  /// In zh, this message translates to:
  /// **'第 {from}–{to} 周'**
  String pluginBuilderPlanWeeks(int from, int to);

  /// No description provided for @pluginBuilderPlanWeek.
  ///
  /// In zh, this message translates to:
  /// **'第 {from} 周'**
  String pluginBuilderPlanWeek(int from);

  /// No description provided for @pluginBuilderPlanPractice.
  ///
  /// In zh, this message translates to:
  /// **'{title}，每周 {times} 次，每次 {minutes} 分钟'**
  String pluginBuilderPlanPractice(String title, String times, int minutes);

  /// No description provided for @pluginBuilderPlanGoal.
  ///
  /// In zh, this message translates to:
  /// **'练到：{text}'**
  String pluginBuilderPlanGoal(String text);

  /// No description provided for @pluginBuilderPlanStageName.
  ///
  /// In zh, this message translates to:
  /// **'这一段叫什么'**
  String get pluginBuilderPlanStageName;

  /// No description provided for @pluginBuilderPlanStageWeeks.
  ///
  /// In zh, this message translates to:
  /// **'练几周'**
  String get pluginBuilderPlanStageWeeks;

  /// No description provided for @pluginBuilderPlanWeekCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 周'**
  String pluginBuilderPlanWeekCount(int count);

  /// No description provided for @pluginBuilderPlanWhat.
  ///
  /// In zh, this message translates to:
  /// **'练什么'**
  String get pluginBuilderPlanWhat;

  /// No description provided for @pluginBuilderPlanTimes.
  ///
  /// In zh, this message translates to:
  /// **'每周 {count} 次'**
  String pluginBuilderPlanTimes(int count);

  /// No description provided for @pluginBuilderPlanMinutes.
  ///
  /// In zh, this message translates to:
  /// **'每次 {count} 分钟'**
  String pluginBuilderPlanMinutes(int count);

  /// No description provided for @pluginBuilderPlanHow.
  ///
  /// In zh, this message translates to:
  /// **'怎么练（可以不写）'**
  String get pluginBuilderPlanHow;

  /// No description provided for @pluginBuilderPlanOutcome.
  ///
  /// In zh, this message translates to:
  /// **'练到什么程度'**
  String get pluginBuilderPlanOutcome;

  /// No description provided for @pluginBuilderPlanAddPractice.
  ///
  /// In zh, this message translates to:
  /// **'＋ 再加一项练习（最多 {max} 项）'**
  String pluginBuilderPlanAddPractice(int max);

  /// No description provided for @pluginBuilderPlanAddStage.
  ///
  /// In zh, this message translates to:
  /// **'＋ 再加一段（最多 {max} 段）'**
  String pluginBuilderPlanAddStage(int max);

  /// No description provided for @pluginBuilderPlanRemoveStage.
  ///
  /// In zh, this message translates to:
  /// **'删掉这一段'**
  String get pluginBuilderPlanRemoveStage;

  /// No description provided for @pluginBuilderPlanDraftNote.
  ///
  /// In zh, this message translates to:
  /// **'这是 AI 写的草稿，改成适合你的。量力而行，有伤病先问医生'**
  String get pluginBuilderPlanDraftNote;

  /// No description provided for @pluginBuilderPlanOwnNote.
  ///
  /// In zh, this message translates to:
  /// **'量力而行，有伤病先问医生'**
  String get pluginBuilderPlanOwnNote;

  /// No description provided for @pluginBuilderPlanEditNote.
  ///
  /// In zh, this message translates to:
  /// **'已经排好的练习不变，以后新排的用新的计划。练完的段也留着，删了后面的会提前。想马上都换成新的，对秘书说\"重新排一下{name}\"'**
  String pluginBuilderPlanEditNote(String name);

  /// No description provided for @pluginBuilderPlanStart.
  ///
  /// In zh, this message translates to:
  /// **'想开始时，说'**
  String get pluginBuilderPlanStart;

  /// No description provided for @pluginBuilderAutoPlanStart.
  ///
  /// In zh, this message translates to:
  /// **'开始练{name}'**
  String pluginBuilderAutoPlanStart(String name);

  /// No description provided for @pluginBuilderAutoPlanStartShort.
  ///
  /// In zh, this message translates to:
  /// **'开始{name}'**
  String pluginBuilderAutoPlanStartShort(String name);

  /// No description provided for @pluginBuilderAutoIntroPlan.
  ///
  /// In zh, this message translates to:
  /// **'一共 {weeks} 周，每周 {times} 次'**
  String pluginBuilderAutoIntroPlan(int weeks, String times);

  /// No description provided for @pluginBuilderNeedPlanStageName.
  ///
  /// In zh, this message translates to:
  /// **'写一下这一段叫什么'**
  String get pluginBuilderNeedPlanStageName;

  /// No description provided for @pluginBuilderNeedPlanPractice.
  ///
  /// In zh, this message translates to:
  /// **'写一下练什么'**
  String get pluginBuilderNeedPlanPractice;

  /// No description provided for @pluginBuilderNeedPlanOutcome.
  ///
  /// In zh, this message translates to:
  /// **'写一下练到什么程度'**
  String get pluginBuilderNeedPlanOutcome;

  /// No description provided for @pluginBuilderPlanTooOften.
  ///
  /// In zh, this message translates to:
  /// **'一周最多练 {max} 次'**
  String pluginBuilderPlanTooOften(int max);

  /// No description provided for @pluginBuilderPlanTooLong.
  ///
  /// In zh, this message translates to:
  /// **'一共最多 {max} 周'**
  String pluginBuilderPlanTooLong(int max);

  /// No description provided for @pluginBuilderScenePlan.
  ///
  /// In zh, this message translates to:
  /// **'想开始的时候'**
  String get pluginBuilderScenePlan;

  /// No description provided for @pluginBuilderScenePlanNote.
  ///
  /// In zh, this message translates to:
  /// **'说行之前不会建任务，后面几周夜里接着排'**
  String get pluginBuilderScenePlanNote;

  /// No description provided for @pluginBuilderPartPlan.
  ///
  /// In zh, this message translates to:
  /// **'练习计划'**
  String get pluginBuilderPartPlan;

  /// No description provided for @pluginBuilderPlanAdd.
  ///
  /// In zh, this message translates to:
  /// **'＋ 加一份练习计划'**
  String get pluginBuilderPlanAdd;

  /// No description provided for @pluginBuilderPlanRemove.
  ///
  /// In zh, this message translates to:
  /// **'不要这份计划'**
  String get pluginBuilderPlanRemove;

  /// No description provided for @pluginReminderOnThisPhone.
  ///
  /// In zh, this message translates to:
  /// **'到点在这台手机提醒我'**
  String get pluginReminderOnThisPhone;

  /// No description provided for @pluginReminderFull.
  ///
  /// In zh, this message translates to:
  /// **'这台手机上的提醒满了，这个不会响。少设几个别的就行'**
  String get pluginReminderFull;

  /// No description provided for @pluginMarketTabMine.
  ///
  /// In zh, this message translates to:
  /// **'我的插件'**
  String get pluginMarketTabMine;

  /// No description provided for @pluginMarketTabMarket.
  ///
  /// In zh, this message translates to:
  /// **'市场'**
  String get pluginMarketTabMarket;

  /// No description provided for @pluginMarketSearch.
  ///
  /// In zh, this message translates to:
  /// **'搜插件名、简介、作者'**
  String get pluginMarketSearch;

  /// No description provided for @pluginMarketEmpty.
  ///
  /// In zh, this message translates to:
  /// **'市场里还没有插件'**
  String get pluginMarketEmpty;

  /// No description provided for @pluginMarketNoMatches.
  ///
  /// In zh, this message translates to:
  /// **'没找到'**
  String get pluginMarketNoMatches;

  /// No description provided for @pluginMarketAuthor.
  ///
  /// In zh, this message translates to:
  /// **'作者：{name}'**
  String pluginMarketAuthor(String name);

  /// No description provided for @pluginMarketReview.
  ///
  /// In zh, this message translates to:
  /// **'审核'**
  String get pluginMarketReview;

  /// No description provided for @pluginMarketReviewSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'待审核 {pending} · 问题反映 {reports}'**
  String pluginMarketReviewSubtitle(int pending, int reports);

  /// No description provided for @pluginMarketSectionTitle.
  ///
  /// In zh, this message translates to:
  /// **'插件市场'**
  String get pluginMarketSectionTitle;

  /// No description provided for @pluginMarketStatusNone.
  ///
  /// In zh, this message translates to:
  /// **'还没上架'**
  String get pluginMarketStatusNone;

  /// No description provided for @pluginMarketStatusInReview.
  ///
  /// In zh, this message translates to:
  /// **'审核中'**
  String get pluginMarketStatusInReview;

  /// No description provided for @pluginMarketStatusListed.
  ///
  /// In zh, this message translates to:
  /// **'已上架'**
  String get pluginMarketStatusListed;

  /// No description provided for @pluginMarketStatusListedNewVersion.
  ///
  /// In zh, this message translates to:
  /// **'已上架，新版审核中'**
  String get pluginMarketStatusListedNewVersion;

  /// No description provided for @pluginMarketStatusDelisted.
  ///
  /// In zh, this message translates to:
  /// **'已下架'**
  String get pluginMarketStatusDelisted;

  /// No description provided for @pluginMarketStatusBlocked.
  ///
  /// In zh, this message translates to:
  /// **'被下架：{reason}'**
  String pluginMarketStatusBlocked(String reason);

  /// No description provided for @pluginMarketRejectReason.
  ///
  /// In zh, this message translates to:
  /// **'没通过：{reason}'**
  String pluginMarketRejectReason(String reason);

  /// No description provided for @pluginMarketSubmit.
  ///
  /// In zh, this message translates to:
  /// **'申请上架'**
  String get pluginMarketSubmit;

  /// No description provided for @pluginMarketSubmitNewVersion.
  ///
  /// In zh, this message translates to:
  /// **'提交新版本'**
  String get pluginMarketSubmitNewVersion;

  /// No description provided for @pluginMarketWithdraw.
  ///
  /// In zh, this message translates to:
  /// **'撤回申请'**
  String get pluginMarketWithdraw;

  /// No description provided for @pluginMarketUnlist.
  ///
  /// In zh, this message translates to:
  /// **'下架'**
  String get pluginMarketUnlist;

  /// No description provided for @pluginMarketAuthorNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'作者名（别人看得到）'**
  String get pluginMarketAuthorNameLabel;

  /// No description provided for @pluginMarketSubmitHint.
  ///
  /// In zh, this message translates to:
  /// **'通过后，别人能看到插件里的全部文字。不要写个人信息。'**
  String get pluginMarketSubmitHint;

  /// No description provided for @pluginMarketSubmitButton.
  ///
  /// In zh, this message translates to:
  /// **'提交'**
  String get pluginMarketSubmitButton;

  /// No description provided for @pluginMarketUnlistConfirm.
  ///
  /// In zh, this message translates to:
  /// **'下架后市场里看不到了，已经装了的人照常能用。'**
  String get pluginMarketUnlistConfirm;

  /// No description provided for @pluginMarketDelisted.
  ///
  /// In zh, this message translates to:
  /// **'已下架，不会再更新'**
  String get pluginMarketDelisted;

  /// No description provided for @pluginMarketBlocked.
  ///
  /// In zh, this message translates to:
  /// **'已下架，暂停使用：{reason}'**
  String pluginMarketBlocked(String reason);

  /// No description provided for @pluginMarketBlockedNoReason.
  ///
  /// In zh, this message translates to:
  /// **'已下架，暂停使用'**
  String get pluginMarketBlockedNoReason;

  /// No description provided for @pluginMarketReport.
  ///
  /// In zh, this message translates to:
  /// **'反映问题'**
  String get pluginMarketReport;

  /// No description provided for @pluginMarketReportHint.
  ///
  /// In zh, this message translates to:
  /// **'哪里有问题？只有审核的人看得到'**
  String get pluginMarketReportHint;

  /// No description provided for @pluginMarketReported.
  ///
  /// In zh, this message translates to:
  /// **'已收到'**
  String get pluginMarketReported;

  /// No description provided for @pluginMarketDeleteNote.
  ///
  /// In zh, this message translates to:
  /// **'市场上的也会一起下架，装了的人照常能用。'**
  String get pluginMarketDeleteNote;

  /// No description provided for @reviewTitle.
  ///
  /// In zh, this message translates to:
  /// **'目标与复盘'**
  String get reviewTitle;

  /// No description provided for @reviewPreviousMonth.
  ///
  /// In zh, this message translates to:
  /// **'上个月'**
  String get reviewPreviousMonth;

  /// No description provided for @reviewNextMonth.
  ///
  /// In zh, this message translates to:
  /// **'下个月'**
  String get reviewNextMonth;

  /// No description provided for @reviewSoFar.
  ///
  /// In zh, this message translates to:
  /// **'到今天为止'**
  String get reviewSoFar;

  /// No description provided for @reviewTotal.
  ///
  /// In zh, this message translates to:
  /// **'安排 {planned} 件，打勾 {done} 件'**
  String reviewTotal(int planned, int done);

  /// No description provided for @reviewPercent.
  ///
  /// In zh, this message translates to:
  /// **'{percent}%'**
  String reviewPercent(int percent);

  /// No description provided for @reviewHintNow.
  ///
  /// In zh, this message translates to:
  /// **'今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。'**
  String get reviewHintNow;

  /// No description provided for @reviewHintPast.
  ///
  /// In zh, this message translates to:
  /// **'做了但忘了打勾的，去日历补上，这里会跟着变。'**
  String get reviewHintPast;

  /// No description provided for @reviewPeriodsTitle.
  ///
  /// In zh, this message translates to:
  /// **'什么时候最容易做完'**
  String get reviewPeriodsTitle;

  /// No description provided for @reviewMorning.
  ///
  /// In zh, this message translates to:
  /// **'早上'**
  String get reviewMorning;

  /// No description provided for @reviewMorningHours.
  ///
  /// In zh, this message translates to:
  /// **'12 点前'**
  String get reviewMorningHours;

  /// No description provided for @reviewAfternoon.
  ///
  /// In zh, this message translates to:
  /// **'下午'**
  String get reviewAfternoon;

  /// No description provided for @reviewAfternoonHours.
  ///
  /// In zh, this message translates to:
  /// **'12 到 18 点'**
  String get reviewAfternoonHours;

  /// No description provided for @reviewEvening.
  ///
  /// In zh, this message translates to:
  /// **'晚上'**
  String get reviewEvening;

  /// No description provided for @reviewEveningHours.
  ///
  /// In zh, this message translates to:
  /// **'18 点后'**
  String get reviewEveningHours;

  /// No description provided for @reviewUntimed.
  ///
  /// In zh, this message translates to:
  /// **'没定时间'**
  String get reviewUntimed;

  /// No description provided for @reviewCount.
  ///
  /// In zh, this message translates to:
  /// **'{done} / {planned} 件'**
  String reviewCount(int done, int planned);

  /// No description provided for @reviewPeriodSpoken.
  ///
  /// In zh, this message translates to:
  /// **'{period}，安排 {planned} 件，打勾 {done} 件，{percent}%'**
  String reviewPeriodSpoken(String period, int planned, int done, int percent);

  /// No description provided for @reviewPeriodWithHours.
  ///
  /// In zh, this message translates to:
  /// **'{period}（{hours}）'**
  String reviewPeriodWithHours(String period, String hours);

  /// No description provided for @reviewPostponedTitle.
  ///
  /// In zh, this message translates to:
  /// **'延期最多的'**
  String get reviewPostponedTitle;

  /// No description provided for @reviewPostponedLine.
  ///
  /// In zh, this message translates to:
  /// **'原定 {date} · 延期 {count} 次'**
  String reviewPostponedLine(String date, int count);

  /// No description provided for @reviewPostponedLineDone.
  ///
  /// In zh, this message translates to:
  /// **'原定 {date} · 延期 {count} 次 · 已打勾'**
  String reviewPostponedLineDone(String date, int count);

  /// No description provided for @reviewEmpty.
  ///
  /// In zh, this message translates to:
  /// **'这个月没有可以复盘的任务'**
  String get reviewEmpty;

  /// No description provided for @reviewEmptyHint.
  ///
  /// In zh, this message translates to:
  /// **'过了原定日子的任务，或者打了勾的任务，才会算进来'**
  String get reviewEmptyHint;

  /// No description provided for @reviewGoalsTitle.
  ///
  /// In zh, this message translates to:
  /// **'这个月的目标 · 达成 {achieved} / {total}'**
  String reviewGoalsTitle(int achieved, int total);

  /// No description provided for @reviewGoalsTitleNone.
  ///
  /// In zh, this message translates to:
  /// **'这个月的目标'**
  String get reviewGoalsTitleNone;

  /// No description provided for @reviewGoalsHint.
  ///
  /// In zh, this message translates to:
  /// **'这个月还没有定目标。在下面跟秘书说一个，比如「月底前读完 2 本书」，到期了在这里看达成没有。'**
  String get reviewGoalsHint;

  /// No description provided for @reviewGoalYear.
  ///
  /// In zh, this message translates to:
  /// **'年目标'**
  String get reviewGoalYear;

  /// No description provided for @reviewGoalMonth.
  ///
  /// In zh, this message translates to:
  /// **'月目标'**
  String get reviewGoalMonth;

  /// No description provided for @reviewGoalWeek.
  ///
  /// In zh, this message translates to:
  /// **'周目标'**
  String get reviewGoalWeek;

  /// No description provided for @reviewGoalLine.
  ///
  /// In zh, this message translates to:
  /// **'{level} · 到 {date}'**
  String reviewGoalLine(String level, String date);

  /// No description provided for @reviewGoalLineNote.
  ///
  /// In zh, this message translates to:
  /// **'{level} · 到 {date} · {note}'**
  String reviewGoalLineNote(String level, String date, String note);

  /// No description provided for @reviewGoalAchieved.
  ///
  /// In zh, this message translates to:
  /// **'达成了'**
  String get reviewGoalAchieved;

  /// No description provided for @reviewGoalMissed.
  ///
  /// In zh, this message translates to:
  /// **'没做到'**
  String get reviewGoalMissed;

  /// No description provided for @reviewGoalUnconfirmed.
  ///
  /// In zh, this message translates to:
  /// **'还没确认'**
  String get reviewGoalUnconfirmed;

  /// No description provided for @reviewGoalOngoing.
  ///
  /// In zh, this message translates to:
  /// **'进行中'**
  String get reviewGoalOngoing;

  /// No description provided for @reviewGoalsUnconfirmed.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 个还没确认，点「达成了」或「没做到」标一下。'**
  String reviewGoalsUnconfirmed(int count);

  /// No description provided for @reviewGoalsMore.
  ///
  /// In zh, this message translates to:
  /// **'还有 {count} 个没有列出来'**
  String reviewGoalsMore(int count);

  /// No description provided for @reviewAdviceTitle.
  ///
  /// In zh, this message translates to:
  /// **'秘书的建议'**
  String get reviewAdviceTitle;

  /// No description provided for @reviewAdviceIntro.
  ///
  /// In zh, this message translates to:
  /// **'看着这个月的数字和目标，写几条下个月怎么安排。'**
  String get reviewAdviceIntro;

  /// No description provided for @reviewAdviceWrite.
  ///
  /// In zh, this message translates to:
  /// **'让秘书写几句'**
  String get reviewAdviceWrite;

  /// No description provided for @reviewAdviceWriting.
  ///
  /// In zh, this message translates to:
  /// **'正在写…'**
  String get reviewAdviceWriting;

  /// No description provided for @reviewAdviceCost.
  ///
  /// In zh, this message translates to:
  /// **'写一次通常扣 1 点，写好就存下来，再打开不扣点。'**
  String get reviewAdviceCost;

  /// No description provided for @reviewAdviceOutdated.
  ///
  /// In zh, this message translates to:
  /// **'写完以后数字变了，可以重写。'**
  String get reviewAdviceOutdated;

  /// No description provided for @reviewAdviceRewrite.
  ///
  /// In zh, this message translates to:
  /// **'重写'**
  String get reviewAdviceRewrite;

  /// No description provided for @settingsSectionPlan.
  ///
  /// In zh, this message translates to:
  /// **'日程'**
  String get settingsSectionPlan;

  /// No description provided for @settingsReviewHint.
  ///
  /// In zh, this message translates to:
  /// **'定目标，看完成情况'**
  String get settingsReviewHint;

  /// No description provided for @remoteEntry.
  ///
  /// In zh, this message translates to:
  /// **'接一个外部服务'**
  String get remoteEntry;

  /// No description provided for @remoteEntryHint.
  ///
  /// In zh, this message translates to:
  /// **'别人做好的服务（MCP），填地址就能用'**
  String get remoteEntryHint;

  /// No description provided for @remoteIntro.
  ///
  /// In zh, this message translates to:
  /// **'代码在对方的服务器上运行，我们没有审核过它。密钥只用来访问这个地址。'**
  String get remoteIntro;

  /// No description provided for @remoteUrl.
  ///
  /// In zh, this message translates to:
  /// **'服务地址'**
  String get remoteUrl;

  /// No description provided for @remoteAuthNone.
  ///
  /// In zh, this message translates to:
  /// **'不用密钥'**
  String get remoteAuthNone;

  /// No description provided for @remoteAuthBearer.
  ///
  /// In zh, this message translates to:
  /// **'Bearer 密钥'**
  String get remoteAuthBearer;

  /// No description provided for @remoteAuthHeader.
  ///
  /// In zh, this message translates to:
  /// **'自定义请求头'**
  String get remoteAuthHeader;

  /// No description provided for @remoteHeader.
  ///
  /// In zh, this message translates to:
  /// **'请求头名字'**
  String get remoteHeader;

  /// No description provided for @remoteKey.
  ///
  /// In zh, this message translates to:
  /// **'密钥'**
  String get remoteKey;

  /// No description provided for @remoteList.
  ///
  /// In zh, this message translates to:
  /// **'列出功能'**
  String get remoteList;

  /// No description provided for @remoteListing.
  ///
  /// In zh, this message translates to:
  /// **'正在连接…'**
  String get remoteListing;

  /// No description provided for @remoteNoTools.
  ///
  /// In zh, this message translates to:
  /// **'这个服务没有能用的功能'**
  String get remoteNoTools;

  /// No description provided for @remotePick.
  ///
  /// In zh, this message translates to:
  /// **'选功能（最多 5 个）'**
  String get remotePick;

  /// No description provided for @remoteReadOnly.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get remoteReadOnly;

  /// No description provided for @remoteWrites.
  ///
  /// In zh, this message translates to:
  /// **'会改对方数据'**
  String get remoteWrites;

  /// No description provided for @remoteName.
  ///
  /// In zh, this message translates to:
  /// **'名字'**
  String get remoteName;

  /// No description provided for @remoteGlyph.
  ///
  /// In zh, this message translates to:
  /// **'图标上的字'**
  String get remoteGlyph;

  /// No description provided for @remoteTry.
  ///
  /// In zh, this message translates to:
  /// **'试一次'**
  String get remoteTry;

  /// No description provided for @remoteTryHint.
  ///
  /// In zh, this message translates to:
  /// **'会真的调用对方，按用量扣点'**
  String get remoteTryHint;

  /// No description provided for @remoteTrying.
  ///
  /// In zh, this message translates to:
  /// **'正在试…'**
  String get remoteTrying;

  /// No description provided for @remoteSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get remoteSave;

  /// No description provided for @remoteNotAllowed.
  ///
  /// In zh, this message translates to:
  /// **'你还不能接外部服务'**
  String get remoteNotAllowed;

  /// No description provided for @remoteAuthQuery.
  ///
  /// In zh, this message translates to:
  /// **'写在网址里'**
  String get remoteAuthQuery;

  /// No description provided for @remoteParam.
  ///
  /// In zh, this message translates to:
  /// **'参数名（如 key、ak）'**
  String get remoteParam;

  /// No description provided for @remoteUrlQuery.
  ///
  /// In zh, this message translates to:
  /// **'把问号后面的部分删掉，密钥填到密钥框里，密钥方式选「写在网址里」'**
  String get remoteUrlQuery;

  /// No description provided for @remoteUnmarked.
  ///
  /// In zh, this message translates to:
  /// **'对方没标，按会改数据算'**
  String get remoteUnmarked;

  /// No description provided for @remoteMark.
  ///
  /// In zh, this message translates to:
  /// **'这个只是查东西（标错了，秘书可能在你没要求时改对方的数据）'**
  String get remoteMark;

  /// No description provided for @reviewViewWeek.
  ///
  /// In zh, this message translates to:
  /// **'周'**
  String get reviewViewWeek;

  /// No description provided for @reviewViewMonth.
  ///
  /// In zh, this message translates to:
  /// **'月'**
  String get reviewViewMonth;

  /// No description provided for @reviewViewQuarter.
  ///
  /// In zh, this message translates to:
  /// **'季'**
  String get reviewViewQuarter;

  /// No description provided for @reviewViewYear.
  ///
  /// In zh, this message translates to:
  /// **'年'**
  String get reviewViewYear;

  /// No description provided for @reviewPrevWeek.
  ///
  /// In zh, this message translates to:
  /// **'上一周'**
  String get reviewPrevWeek;

  /// No description provided for @reviewNextWeek.
  ///
  /// In zh, this message translates to:
  /// **'下一周'**
  String get reviewNextWeek;

  /// No description provided for @reviewPrevQuarter.
  ///
  /// In zh, this message translates to:
  /// **'上一季'**
  String get reviewPrevQuarter;

  /// No description provided for @reviewNextQuarter.
  ///
  /// In zh, this message translates to:
  /// **'下一季'**
  String get reviewNextQuarter;

  /// No description provided for @reviewPrevYear.
  ///
  /// In zh, this message translates to:
  /// **'上一年'**
  String get reviewPrevYear;

  /// No description provided for @reviewNextYear.
  ///
  /// In zh, this message translates to:
  /// **'下一年'**
  String get reviewNextYear;

  /// No description provided for @reviewSoFarWeek.
  ///
  /// In zh, this message translates to:
  /// **'到今天为止'**
  String get reviewSoFarWeek;

  /// No description provided for @reviewSoFarQuarter.
  ///
  /// In zh, this message translates to:
  /// **'到今天为止'**
  String get reviewSoFarQuarter;

  /// No description provided for @reviewSoFarYear.
  ///
  /// In zh, this message translates to:
  /// **'到今天为止'**
  String get reviewSoFarYear;

  /// No description provided for @reviewWeekTitle.
  ///
  /// In zh, this message translates to:
  /// **'{start} – {end}'**
  String reviewWeekTitle(String start, String end);

  /// No description provided for @reviewQuarterTitle.
  ///
  /// In zh, this message translates to:
  /// **'{year}年第{quarter}季度'**
  String reviewQuarterTitle(int year, int quarter);

  /// No description provided for @reviewEmptyWeek.
  ///
  /// In zh, this message translates to:
  /// **'这周没有可以复盘的任务'**
  String get reviewEmptyWeek;

  /// No description provided for @reviewEmptyQuarter.
  ///
  /// In zh, this message translates to:
  /// **'这一季没有可以复盘的任务'**
  String get reviewEmptyQuarter;

  /// No description provided for @reviewEmptyYear.
  ///
  /// In zh, this message translates to:
  /// **'这一年没有可以复盘的任务'**
  String get reviewEmptyYear;

  /// No description provided for @reviewGoalsTitleWeek.
  ///
  /// In zh, this message translates to:
  /// **'这周的目标 · 达成 {achieved} / {total}'**
  String reviewGoalsTitleWeek(int achieved, int total);

  /// No description provided for @reviewGoalsTitleQuarter.
  ///
  /// In zh, this message translates to:
  /// **'这一季的目标 · 达成 {achieved} / {total}'**
  String reviewGoalsTitleQuarter(int achieved, int total);

  /// No description provided for @reviewGoalsTitleYear.
  ///
  /// In zh, this message translates to:
  /// **'这一年的目标 · 达成 {achieved} / {total}'**
  String reviewGoalsTitleYear(int achieved, int total);

  /// No description provided for @reviewGoalsTitleWeekNone.
  ///
  /// In zh, this message translates to:
  /// **'这周的目标'**
  String get reviewGoalsTitleWeekNone;

  /// No description provided for @reviewGoalsTitleQuarterNone.
  ///
  /// In zh, this message translates to:
  /// **'这一季的目标'**
  String get reviewGoalsTitleQuarterNone;

  /// No description provided for @reviewGoalsTitleYearNone.
  ///
  /// In zh, this message translates to:
  /// **'这一年的目标'**
  String get reviewGoalsTitleYearNone;

  /// No description provided for @reviewGoalsHintWeek.
  ///
  /// In zh, this message translates to:
  /// **'这周还没有定目标。在下面跟秘书说一个，比如「这周跑步 2 次」，到期了在这里看达成没有。'**
  String get reviewGoalsHintWeek;

  /// No description provided for @reviewGoalsHintQuarter.
  ///
  /// In zh, this message translates to:
  /// **'这一季还没有定目标。在下面跟秘书说一个，比如「这一季考下驾照」，到期了在这里看达成没有。'**
  String get reviewGoalsHintQuarter;

  /// No description provided for @reviewGoalsHintYear.
  ///
  /// In zh, this message translates to:
  /// **'今年还没有定目标。在下面跟秘书说一个，比如「今年读完 12 本书」，到期了在这里看达成没有。'**
  String get reviewGoalsHintYear;

  /// No description provided for @reviewGoalUpper.
  ///
  /// In zh, this message translates to:
  /// **'算在「{title}」里 ›'**
  String reviewGoalUpper(String title);

  /// No description provided for @reviewInsideQuarter.
  ///
  /// In zh, this message translates to:
  /// **'里面的季目标 · 达成 {achieved} / {total}'**
  String reviewInsideQuarter(int achieved, int total);

  /// No description provided for @reviewInsideMonth.
  ///
  /// In zh, this message translates to:
  /// **'里面的月目标 · 达成 {achieved} / {total}'**
  String reviewInsideMonth(int achieved, int total);

  /// No description provided for @reviewInsideWeek.
  ///
  /// In zh, this message translates to:
  /// **'里面的周目标 · 达成 {achieved} / {total}'**
  String reviewInsideWeek(int achieved, int total);

  /// No description provided for @reviewSkippedQuarter.
  ///
  /// In zh, this message translates to:
  /// **'还有 {count} 个季目标'**
  String reviewSkippedQuarter(int count);

  /// No description provided for @reviewSkippedMonth.
  ///
  /// In zh, this message translates to:
  /// **'还有 {count} 个月目标'**
  String reviewSkippedMonth(int count);

  /// No description provided for @reviewSkippedWeek.
  ///
  /// In zh, this message translates to:
  /// **'还有 {count} 个周目标'**
  String reviewSkippedWeek(int count);

  /// No description provided for @reviewSkippedShow.
  ///
  /// In zh, this message translates to:
  /// **'展开'**
  String get reviewSkippedShow;

  /// No description provided for @reviewSkippedHide.
  ///
  /// In zh, this message translates to:
  /// **'收起'**
  String get reviewSkippedHide;

  /// No description provided for @reviewQuarter1.
  ///
  /// In zh, this message translates to:
  /// **'第一季'**
  String get reviewQuarter1;

  /// No description provided for @reviewQuarter2.
  ///
  /// In zh, this message translates to:
  /// **'第二季'**
  String get reviewQuarter2;

  /// No description provided for @reviewQuarter3.
  ///
  /// In zh, this message translates to:
  /// **'第三季'**
  String get reviewQuarter3;

  /// No description provided for @reviewQuarter4.
  ///
  /// In zh, this message translates to:
  /// **'第四季'**
  String get reviewQuarter4;

  /// No description provided for @reviewChildUntil.
  ///
  /// In zh, this message translates to:
  /// **'到{date}'**
  String reviewChildUntil(String date);

  /// No description provided for @reviewStandaloneQuarter.
  ///
  /// In zh, this message translates to:
  /// **'单独的季目标'**
  String get reviewStandaloneQuarter;

  /// No description provided for @reviewStandaloneMonth.
  ///
  /// In zh, this message translates to:
  /// **'单独的月目标'**
  String get reviewStandaloneMonth;

  /// No description provided for @reviewStandaloneWeek.
  ///
  /// In zh, this message translates to:
  /// **'单独的周目标'**
  String get reviewStandaloneWeek;

  /// No description provided for @reviewOverdueTitle.
  ///
  /// In zh, this message translates to:
  /// **'之前到期还没确认'**
  String get reviewOverdueTitle;

  /// No description provided for @reviewLaterTitle.
  ///
  /// In zh, this message translates to:
  /// **'以后到期'**
  String get reviewLaterTitle;

  /// No description provided for @reviewGoalQuarter.
  ///
  /// In zh, this message translates to:
  /// **'季目标'**
  String get reviewGoalQuarter;

  /// No description provided for @reviewGoalNoSplit.
  ///
  /// In zh, this message translates to:
  /// **'不拆任务'**
  String get reviewGoalNoSplit;

  /// No description provided for @reviewGoalNote.
  ///
  /// In zh, this message translates to:
  /// **'原因（可不写）'**
  String get reviewGoalNote;

  /// No description provided for @reviewGoalDropConfirm.
  ///
  /// In zh, this message translates to:
  /// **'记成「没做到」会一起删掉还没练的 {count} 次练习，确定吗？'**
  String reviewGoalDropConfirm(int count);

  /// No description provided for @reviewAdviceIntroWeek.
  ///
  /// In zh, this message translates to:
  /// **'看着这周的数字和目标，写几条下周怎么安排。'**
  String get reviewAdviceIntroWeek;

  /// No description provided for @reviewAdviceIntroQuarter.
  ///
  /// In zh, this message translates to:
  /// **'看着这一季的数字和目标，写几条下一季怎么安排。'**
  String get reviewAdviceIntroQuarter;

  /// No description provided for @reviewAdviceIntroYear.
  ///
  /// In zh, this message translates to:
  /// **'看着这一年的数字和目标，写几条下一年怎么安排。'**
  String get reviewAdviceIntroYear;

  /// No description provided for @inlineChatHintReviewWeek.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说这周…'**
  String get inlineChatHintReviewWeek;

  /// No description provided for @inlineChatHintReviewQuarter.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说这一季…'**
  String get inlineChatHintReviewQuarter;

  /// No description provided for @inlineChatHintReviewYear.
  ///
  /// In zh, this message translates to:
  /// **'跟秘书说说今年…'**
  String get inlineChatHintReviewYear;

  /// No description provided for @levelQuarter.
  ///
  /// In zh, this message translates to:
  /// **'季'**
  String get levelQuarter;

  /// No description provided for @taskGoal.
  ///
  /// In zh, this message translates to:
  /// **'目标'**
  String get taskGoal;

  /// No description provided for @taskGoalEdit.
  ///
  /// In zh, this message translates to:
  /// **'改'**
  String get taskGoalEdit;

  /// No description provided for @taskGoalEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没算在任何目标里'**
  String get taskGoalEmpty;

  /// No description provided for @taskGoalFromIt.
  ///
  /// In zh, this message translates to:
  /// **'从它拆出来的'**
  String get taskGoalFromIt;

  /// No description provided for @taskGoalPick.
  ///
  /// In zh, this message translates to:
  /// **'选目标（最多 10 个）'**
  String get taskGoalPick;

  /// No description provided for @taskGoalLockedWhy.
  ///
  /// In zh, this message translates to:
  /// **'这是照计划排的练习，排它的目标不能去掉。'**
  String get taskGoalLockedWhy;

  /// No description provided for @taskGoalTooMany.
  ///
  /// In zh, this message translates to:
  /// **'最多 10 个，现在勾了 {count} 个。去掉几个再保存。'**
  String taskGoalTooMany(int count);

  /// No description provided for @taskGoalOnlyCovering.
  ///
  /// In zh, this message translates to:
  /// **'只列包含这一天的目标，别的目标跟秘书说。'**
  String get taskGoalOnlyCovering;

  /// No description provided for @taskGoalNoneCovering.
  ///
  /// In zh, this message translates to:
  /// **'没有包含这一天的目标。要归到别的时间段的目标，直接跟秘书说。'**
  String get taskGoalNoneCovering;

  /// No description provided for @taskGoalLinked.
  ///
  /// In zh, this message translates to:
  /// **'归到这个目标的事 {total} 件，打勾 {done} 件'**
  String taskGoalLinked(int total, int done);

  /// No description provided for @taskUpper.
  ///
  /// In zh, this message translates to:
  /// **'算在哪个更大的目标里'**
  String get taskUpper;

  /// No description provided for @taskUpperNone.
  ///
  /// In zh, this message translates to:
  /// **'没有'**
  String get taskUpperNone;

  /// No description provided for @taskUpperNoOptions.
  ///
  /// In zh, this message translates to:
  /// **'没有可以选的更大目标'**
  String get taskUpperNoOptions;

  /// No description provided for @taskUpperPick.
  ///
  /// In zh, this message translates to:
  /// **'选一个更大的目标'**
  String get taskUpperPick;

  /// No description provided for @taskUpperHint.
  ///
  /// In zh, this message translates to:
  /// **'只列级别更大、日期包含它到期那天的目标'**
  String get taskUpperHint;

  /// No description provided for @taskUpperClear.
  ///
  /// In zh, this message translates to:
  /// **'不算在任何目标里'**
  String get taskUpperClear;

  /// No description provided for @reviewCategoriesTitle.
  ///
  /// In zh, this message translates to:
  /// **'时间花在哪'**
  String get reviewCategoriesTitle;

  /// No description provided for @reviewCategoriesTotal.
  ///
  /// In zh, this message translates to:
  /// **'打勾 {count} 件 · {time}，按计划时长算'**
  String reviewCategoriesTotal(int count, String time);

  /// No description provided for @reviewCategoriesUntimed.
  ///
  /// In zh, this message translates to:
  /// **'{count} 件没写时长，只计件数'**
  String reviewCategoriesUntimed(int count);

  /// No description provided for @reviewCategoriesByGoal.
  ///
  /// In zh, this message translates to:
  /// **'按目标'**
  String get reviewCategoriesByGoal;

  /// No description provided for @reviewCategoriesByCategory.
  ///
  /// In zh, this message translates to:
  /// **'按分类'**
  String get reviewCategoriesByCategory;

  /// No description provided for @reviewTimeShared.
  ///
  /// In zh, this message translates to:
  /// **'有 {count} 件事同时算在几个目标里，所以各目标加起来会比总时间多'**
  String reviewTimeShared(int count);

  /// No description provided for @reviewTimeGoalMore.
  ///
  /// In zh, this message translates to:
  /// **'{title} 等 {count} 个'**
  String reviewTimeGoalMore(String title, int count);

  /// No description provided for @reviewCategoriesCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 件'**
  String reviewCategoriesCount(int count);

  /// No description provided for @reviewCategoriesTotalCount.
  ///
  /// In zh, this message translates to:
  /// **'打勾 {count} 件'**
  String reviewCategoriesTotalCount(int count);

  /// No description provided for @reviewCategoriesSum.
  ///
  /// In zh, this message translates to:
  /// **'{count} 件 · {time}'**
  String reviewCategoriesSum(int count, String time);

  /// No description provided for @reviewCategoriesHours.
  ///
  /// In zh, this message translates to:
  /// **'{h} 小时'**
  String reviewCategoriesHours(int h);

  /// No description provided for @reviewCategoriesMinutes.
  ///
  /// In zh, this message translates to:
  /// **'{m} 分钟'**
  String reviewCategoriesMinutes(int m);

  /// No description provided for @reviewCategoriesHoursMinutes.
  ///
  /// In zh, this message translates to:
  /// **'{h} 小时 {m} 分钟'**
  String reviewCategoriesHoursMinutes(int h, int m);

  /// No description provided for @reviewCategoriesUnsorted.
  ///
  /// In zh, this message translates to:
  /// **'还没归类'**
  String get reviewCategoriesUnsorted;

  /// No description provided for @reviewCategoriesSort.
  ///
  /// In zh, this message translates to:
  /// **'AI 归类（还有 {count} 件）'**
  String reviewCategoriesSort(int count);

  /// No description provided for @reviewCategoriesSorting.
  ///
  /// In zh, this message translates to:
  /// **'归类中，还剩 {count} 件'**
  String reviewCategoriesSorting(int count);

  /// No description provided for @reviewCategoriesCost.
  ///
  /// In zh, this message translates to:
  /// **'会把这些事和目标的标题发给 AI。这次大约扣 {points} 点；归过的不再扣，新定了目标才会重对一遍。'**
  String reviewCategoriesCost(int points);

  /// No description provided for @reviewCategoriesGuess.
  ///
  /// In zh, this message translates to:
  /// **'AI 猜的'**
  String get reviewCategoriesGuess;

  /// No description provided for @reviewCategoriesYes.
  ///
  /// In zh, this message translates to:
  /// **'对'**
  String get reviewCategoriesYes;

  /// No description provided for @reviewCategoriesNo.
  ///
  /// In zh, this message translates to:
  /// **'不对'**
  String get reviewCategoriesNo;

  /// No description provided for @reviewCategoriesChange.
  ///
  /// In zh, this message translates to:
  /// **'改分类'**
  String get reviewCategoriesChange;

  /// No description provided for @reviewCategoriesMajor.
  ///
  /// In zh, this message translates to:
  /// **'大类'**
  String get reviewCategoriesMajor;

  /// No description provided for @reviewCategoriesSub.
  ///
  /// In zh, this message translates to:
  /// **'小类（可不填）'**
  String get reviewCategoriesSub;

  /// No description provided for @reviewCategoriesSameName.
  ///
  /// In zh, this message translates to:
  /// **'同名的 {count} 件会一起改。'**
  String reviewCategoriesSameName(int count);

  /// No description provided for @reviewCategoriesSameLater.
  ///
  /// In zh, this message translates to:
  /// **'以后同名的事也照这个归。'**
  String get reviewCategoriesSameLater;

  /// No description provided for @reviewCategoriesWork.
  ///
  /// In zh, this message translates to:
  /// **'工作'**
  String get reviewCategoriesWork;

  /// No description provided for @reviewCategoriesGrowth.
  ///
  /// In zh, this message translates to:
  /// **'学习成长'**
  String get reviewCategoriesGrowth;

  /// No description provided for @reviewCategoriesHealth.
  ///
  /// In zh, this message translates to:
  /// **'健康'**
  String get reviewCategoriesHealth;

  /// No description provided for @reviewCategoriesMind.
  ///
  /// In zh, this message translates to:
  /// **'心理'**
  String get reviewCategoriesMind;

  /// No description provided for @reviewCategoriesFamily.
  ///
  /// In zh, this message translates to:
  /// **'家庭'**
  String get reviewCategoriesFamily;

  /// No description provided for @reviewCategoriesSocial.
  ///
  /// In zh, this message translates to:
  /// **'社交'**
  String get reviewCategoriesSocial;

  /// No description provided for @reviewCategoriesFinance.
  ///
  /// In zh, this message translates to:
  /// **'理财'**
  String get reviewCategoriesFinance;

  /// No description provided for @reviewCategoriesChores.
  ///
  /// In zh, this message translates to:
  /// **'生活事务'**
  String get reviewCategoriesChores;

  /// No description provided for @reviewCategoriesLeisure.
  ///
  /// In zh, this message translates to:
  /// **'兴趣休闲'**
  String get reviewCategoriesLeisure;

  /// No description provided for @reviewCategoriesOther.
  ///
  /// In zh, this message translates to:
  /// **'其他'**
  String get reviewCategoriesOther;

  /// No description provided for @reviewCategoriesNewMajor.
  ///
  /// In zh, this message translates to:
  /// **'新大类'**
  String get reviewCategoriesNewMajor;

  /// No description provided for @reviewCategoriesNameIt.
  ///
  /// In zh, this message translates to:
  /// **'起个名字'**
  String get reviewCategoriesNameIt;

  /// No description provided for @glyphRule.
  ///
  /// In zh, this message translates to:
  /// **'一个汉字，或一到两个字母'**
  String get glyphRule;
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
