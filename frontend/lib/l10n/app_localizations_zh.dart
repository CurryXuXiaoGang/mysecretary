// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Chinese (`zh`).
class AppLocalizationsZh extends AppLocalizations {
  AppLocalizationsZh([String locale = 'zh']) : super(locale);

  @override
  String get appName => '我的秘书';

  @override
  String get tabChat => '聊天';

  @override
  String get tabCalendar => '日历';

  @override
  String get tabMine => '我的';

  @override
  String get settingsLanguage => '语言';

  @override
  String get languageSheetTitle => '选择语言';

  @override
  String get errorGeneric => '操作失败，请稍后重试';

  @override
  String get errorNetwork => '网络连接失败，请检查网络后重试';

  @override
  String get errorThrottled => '操作太频繁，请稍后再试';

  @override
  String get errorValidation => '请检查输入内容是否完整、格式是否正确';

  @override
  String get commonCancel => '取消';

  @override
  String get commonRetry => '重试';

  @override
  String get commonConfirm => '确认';

  @override
  String get commonClose => '关闭';

  @override
  String get commonSubmit => '提交';

  @override
  String get commonClear => '清除';

  @override
  String get authEmail => '邮箱';

  @override
  String get authEmailCode => '邮箱验证码';

  @override
  String get authPassword => '密码';

  @override
  String get authNewPassword => '新密码';

  @override
  String get authSetPassword => '设置密码';

  @override
  String get authPasswordHint => '8–64 位，需同时包含字母和数字';

  @override
  String get authPasswordTooShort => '密码至少需要 8 位';

  @override
  String get authPasswordTooLong => '密码最多 64 位';

  @override
  String get authPasswordNeedsBoth => '密码需要同时包含字母和数字';

  @override
  String get authCodeSent => '验证码已发送，请查收邮件（可能在垃圾邮件里）';

  @override
  String get authCodeSendFailed => '验证码发送失败，请稍后重试';

  @override
  String get authGetCode => '获取验证码';

  @override
  String authResendIn(int seconds) {
    return '${seconds}s 后重发';
  }

  @override
  String get authEnterValidEmail => '请输入正确的邮箱地址';

  @override
  String get authEnterEmailFirst => '请先输入正确的邮箱地址';

  @override
  String get authEnterCode => '请输入邮箱收到的 6 位验证码';

  @override
  String get loginTagline => '用自然语言管理你的任务与日程';

  @override
  String get loginSubmit => '登录';

  @override
  String get loginPasswordRequired => '请输入密码';

  @override
  String get loginFailed => '登录失败，请重试';

  @override
  String get loginGoRegister => '注册新账号';

  @override
  String get loginForgotPassword => '忘记密码？';

  @override
  String get loginAgreementPrefix => '登录即表示你已阅读并同意';

  @override
  String get legalTermsLink => '《用户协议》';

  @override
  String get legalPrivacyLink => '《隐私政策》';

  @override
  String get legalAnd => '和';

  @override
  String get registerTitle => '注册账号';

  @override
  String get registerAgreeFirst => '请先勾选同意《用户协议》和《隐私政策》';

  @override
  String get registerAgreementPrefix => '我已阅读并同意';

  @override
  String get registerFailed => '注册失败，请重试';

  @override
  String get registerSubmit => '注册并登录';

  @override
  String get forgotTitle => '重置密码';

  @override
  String get forgotEmailLabel => '注册时使用的邮箱';

  @override
  String get forgotEmailFirst => '请先输入注册时使用的邮箱';

  @override
  String get forgotDone => '密码已重置，请用新密码登录';

  @override
  String get forgotFailed => '重置失败，请重试';

  @override
  String get forgotSubmit => '重置密码';

  @override
  String get chatGreetingEvening =>
      '好的，今天的安排都完成得怎么样了？我来帮你总结一下，也可以看看明天有什么需要提前准备的。';

  @override
  String get chatGreetingMorningEmpty => '早上好！今天暂时还没有安排，想做点什么？告诉我，我来帮你规划。';

  @override
  String get chatGreetingProgress => '现在进行到哪里了？有需要调整今天安排的吗？';

  @override
  String chatGreetingMorning(String titles, String more) {
    return '早上好！今天有以下安排：\n$titles$more\n\n有什么需要调整的吗？';
  }

  @override
  String chatGreetingStartTime(String time) {
    return '（$time）';
  }

  @override
  String chatGreetingTotal(int count) {
    return '…共$count项';
  }

  @override
  String chatTimeYesterday(String time) {
    return '昨天 $time';
  }

  @override
  String get chatTitleStreaming => '正在思考…';

  @override
  String get chatTitleIdle => '随时为您服务';

  @override
  String get chatTtsOn => '开启语音播报';

  @override
  String get chatTtsOff => '关闭语音播报';

  @override
  String get chatInputHint => '有什么想安排的…';

  @override
  String get chatInputHintNoCredits => '点数不足，请先充值';

  @override
  String get chatNoCreditsBanner => '点数不足，点击充值继续使用';

  @override
  String get chatTooLong => '内容太长，请精简或分成几条说';

  @override
  String chatReleaseToSend(int seconds) {
    return '松开发送 ${seconds}s';
  }

  @override
  String get chatAndroidMicTooltip => '请使用键盘上的麦克风进行语音输入';

  @override
  String get chatAndroidMicHint => '请点击键盘右下角麦克风 🎤 进行语音输入';

  @override
  String chatVoiceUnavailable(String detail) {
    return '语音识别不可用：$detail';
  }

  @override
  String get chatProactiveLabel => '智能问候';

  @override
  String get taskLevelYear => '年';

  @override
  String get taskLevelMonth => '月';

  @override
  String get taskLevelWeek => '周';

  @override
  String get taskLevelDay => '日';

  @override
  String get taskLevelUnknown => '未知';

  @override
  String taskLevelTask(String level) {
    return '$level级任务';
  }

  @override
  String get taskStatusDone => '已完成';

  @override
  String get taskStatusCancelled => '已取消';

  @override
  String get taskStatusNotStarted => '未开始';

  @override
  String get taskStatusInProgress => '进行中';

  @override
  String get taskStatusUnconfirmed => '未确认';

  @override
  String get calendarTitle => '我的日历';

  @override
  String get calendarToday => '今天';

  @override
  String calendarProgress(int done, int total) {
    return '$done / $total 项已完成';
  }

  @override
  String calendarTaskCount(int count) {
    return '$count 项安排';
  }

  @override
  String get calendarAllDone => '全部完成';

  @override
  String calendarAbout(int minutes) {
    return '约$minutes分钟';
  }

  @override
  String calendarCheckDone(String title) {
    return '「$title」已完成，点击取消';
  }

  @override
  String calendarCheckUndo(String title) {
    return '标记「$title」为已完成';
  }

  @override
  String get calendarEmpty => '暂无安排';

  @override
  String get calendarEmptyHint => '通过聊天添加任务';

  @override
  String get taskDetailTitle => '任务详情';

  @override
  String get taskDetailNotFound => '任务不存在';

  @override
  String get taskDetailAncestorsLabel => '来源链路';

  @override
  String get taskDetailTimeRange => '时间段';

  @override
  String get taskDetailPeriodLabel => '覆盖日期';

  @override
  String taskDetailPeriodRange(String start, String end) {
    return '$start 至 $end';
  }

  @override
  String get taskDetailEstimate => '预计耗时';

  @override
  String taskDetailEstimateValue(int minutes) {
    return '约 $minutes 分钟';
  }

  @override
  String get taskDetailStatus => '状态';

  @override
  String get taskDetailLoadFailed => '加载失败，请稍后重试';

  @override
  String get taskDetailMarkAsDone => '标记为已完成';

  @override
  String get taskDetailNotes => '备注';

  @override
  String get taskDetailEditHint => '时间、标题等修改请通过聊天告知助手';
}
