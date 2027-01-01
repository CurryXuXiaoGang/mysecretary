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
  String get commonSave => '保存';

  @override
  String get commonCopy => '复制';

  @override
  String get commonCopied => '已复制';

  @override
  String get copyHint => '长按消息或卡片可以复制';

  @override
  String get nameEnter => '请输入名字';

  @override
  String get nameTooLong => '名字最多 20 个字符';

  @override
  String get nameBadChars => '名字不能包含换行';

  @override
  String get nameSaveFailed => '保存失败，请稍后重试';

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
  String get authNickname => '昵称';

  @override
  String get authEnterNickname => '请输入昵称';

  @override
  String get authNicknameTooLong => '昵称最多 20 个字符';

  @override
  String get authNicknameBadChars => '昵称不能包含换行';

  @override
  String get loginTagline => '用自然语言管理你的任务与日程';

  @override
  String get loginSubmit => '登录';

  @override
  String get loginPasswordRequired => '请输入密码';

  @override
  String get loginFailed => '登录失败，请重试';

  @override
  String get loginMfaCode => '两步验证码';

  @override
  String get loginMfaHint => '请输入验证器里的 6 位验证码';

  @override
  String loginRetryInSeconds(int seconds) {
    return '（约 $seconds 秒后可重试）';
  }

  @override
  String loginRetryInMinutes(int minutes) {
    return '（约 $minutes 分钟后可重试）';
  }

  @override
  String loginRetryInHours(int hours) {
    return '（约 $hours 小时后可重试）';
  }

  @override
  String loginRetryInHoursMinutes(int hours, int minutes) {
    return '（约 $hours 小时 $minutes 分钟后可重试）';
  }

  @override
  String get offlineTitle => '暂时连不上';

  @override
  String get offlineKept => '你的登录还在，连上以后接着用。';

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
  String get chatSend => '发送';

  @override
  String get inlineChatExpand => '展开对话';

  @override
  String get inlineChatCollapse => '收起对话';

  @override
  String get inlineChatHintCalendar => '跟秘书说说这一天…';

  @override
  String get inlineChatHintTask => '跟秘书说说这条任务…';

  @override
  String get inlineChatHintReview => '跟秘书说说这个月…';

  @override
  String get taskDeleteAction => '删除';

  @override
  String get taskDeleteTooltip => '删除任务';

  @override
  String voiceStatusRecording(int seconds) {
    return '松开放进输入框 · ${seconds}s';
  }

  @override
  String get voiceHintSend => '↑ 上滑直接发送';

  @override
  String get voiceHintEdit => '↓ 下滑改字';

  @override
  String get voiceSendIncomplete => '结果可能不完整，确认后再发送';

  @override
  String get voiceSendBusy => '秘书还在回复，稍后再点发送';

  @override
  String get voiceClear => '清除这次语音';

  @override
  String get voiceGestureHint => '下次按住时上滑直接发送，下滑改字';

  @override
  String get voiceStatusSend => '↑ 松开发送';

  @override
  String get voiceStatusEdit => '↓ 松开编辑';

  @override
  String get voiceStatusSending => '正在整理，完成后发送…';

  @override
  String get voiceMicLabel => '语音输入';

  @override
  String get voiceMicStopHint => '再点两下结束';

  @override
  String get voiceStatusProcessing => '正在整理…';

  @override
  String get voiceErrorPermission => '需要麦克风权限才能语音输入，请在系统设置中开启';

  @override
  String get voiceErrorBusy => '语音服务繁忙，请稍后再试或改用键盘输入';

  @override
  String get voiceErrorNoSound => '没听到声音，请再说一次';

  @override
  String get voiceErrorUnavailable => '语音识别暂时不可用，请改用键盘输入';

  @override
  String get voiceErrorEmpty => '没听清，请再说一次';

  @override
  String get voiceErrorLimit => '已达到 60 秒上限';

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
  String get taskStatusMissed => '没做到';

  @override
  String taskStatusMissedNote(String note) {
    return '没做到 · $note';
  }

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
  String get taskDetailPlanStopped => '这个目标照着练的计划已停用，不会再往后排。已经排好的照常。';

  @override
  String get taskDetailNotes => '备注';

  @override
  String get settingsDefaultNickname => '用户';

  @override
  String get settingsAccountBadge => '私人秘书账户';

  @override
  String get settingsSectionAssistant => '助手设置';

  @override
  String get settingsAssistantAvatar => '秘书头像';

  @override
  String get settingsAssistantAvatarHint => '点击更换助手形象';

  @override
  String get settingsAssistantName => '秘书名字';

  @override
  String get settingsNicknameDialogTitle => '修改昵称';

  @override
  String get settingsVoiceReply => '语音播报';

  @override
  String get settingsVoiceReplyHint => '助手回复时自动朗读';

  @override
  String get settingsHabit => '助手记住的习惯';

  @override
  String get settingsHabitHint => '查看或清除助手记下的偏好';

  @override
  String get settingsSectionTime => '时间偏好';

  @override
  String get settingsMorningGreeting => '晨间问候';

  @override
  String get settingsNightSummary => '晚间总结';

  @override
  String get settingsSleepStart => '睡眠开始';

  @override
  String get settingsSleepEnd => '睡眠结束';

  @override
  String get settingsWorkStart => '工作开始';

  @override
  String get settingsWorkEnd => '工作结束';

  @override
  String get settingsSectionSystem => '系统';

  @override
  String get settingsCalendarPermission => '系统日历权限';

  @override
  String get settingsCalendarPermissionHint => '允许写入任务到系统日历';

  @override
  String get reminderChannelName => '任务提醒';

  @override
  String get pluginReminderChannelName => '插件提醒';

  @override
  String get settingsReminder => '任务提醒';

  @override
  String get settingsReminderPermissionOff => '通知权限已关闭';

  @override
  String get settingsReminderHint => '任务开始时发一条通知';

  @override
  String get settingsOpenSystemSettings => '去系统设置';

  @override
  String get settingsExactOff => '精确提醒未开启，通知可能晚几分钟';

  @override
  String get settingsExactEnable => '去开启精确提醒';

  @override
  String get settingsReminderDenied => '未授予通知权限，任务提醒未开启';

  @override
  String get settingsReminderDialogBody => '需要通知权限才能在任务开始时提醒你，请到系统设置里开启';

  @override
  String get settingsGoToSettings => '去设置';

  @override
  String get settingsUsageStats => '使用数据统计';

  @override
  String get settingsUsageStatsHint => '记录用了哪些功能，不记内容';

  @override
  String get settingsSectionAbout => '关于';

  @override
  String get settingsFeedback => '意见反馈';

  @override
  String get settingsFeedbackHint => '遇到问题或有建议，告诉我们';

  @override
  String get settingsAboutUs => '关于我们';

  @override
  String get legalTermsTitle => '用户协议';

  @override
  String get legalPrivacyTitle => '隐私政策';

  @override
  String get settingsSectionAccount => '账户';

  @override
  String get settingsLogout => '退出登录';

  @override
  String get settingsLogoutConfirm => '确认退出吗？退出后需重新登录';

  @override
  String get settingsLogoutAction => '退出';

  @override
  String get settingsDeleteAccount => '注销账户';

  @override
  String get settingsDeleteFailed => '注销失败，请稍后重试';

  @override
  String settingsBalance(int balance) {
    return '$balance 点';
  }

  @override
  String settingsEstimatedReplies(int count) {
    return '≈ $count 条 AI 回复';
  }

  @override
  String get settingsTopUp => '充值';

  @override
  String get testBannerText => '测试账户 · 每天 04:00 自动清空';

  @override
  String get testBannerSwitchBack => '切回我的账户';

  @override
  String get settingsSwitchToTest => '切换到测试账户';

  @override
  String get settingsSwitchBack => '切回我的账户';

  @override
  String get settingsResetTestData => '清空测试数据';

  @override
  String get settingsResetTestConfirm =>
      '测试账户里的聊天、任务和已安装的插件都会被删除，点数恢复到初始值。确认清空吗？';

  @override
  String get settingsResetTestAction => '清空';

  @override
  String get settingsResetTestDone => '测试数据已清空';

  @override
  String get settingsResetTestFailed => '清空失败，请稍后重试';

  @override
  String get settingsSwitchFailed => '切换失败，请稍后重试';

  @override
  String get settingsTestNoDeviceEffects => '测试账户不写系统日历、不发通知';

  @override
  String get settingsDeleteWarning =>
      '注销后账户立即停用，聊天记录、任务和日历数据将被清除，您在博客的点赞、收藏和评论也会删除。您是博客作者的话，文章和图片也会全部删除；想保留文章，请先在博客退出写作。您上架到插件市场的插件也会停用，已经装了的人不能再使用。此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？';

  @override
  String get settingsDeleteConfirm => '确认注销';

  @override
  String get settingsHabitEmpty => '助手还没有记住你的习惯。聊天时告诉它你的偏好，它会自己记下来。';

  @override
  String get settingsHabitClearHint => '清除后助手不再带着这些内容，之后聊天时还会重新记下新的习惯。';

  @override
  String get settingsHabitClearFailed => '清除失败，请稍后重试';

  @override
  String get settingsHabitCleared => '已清除助手记住的习惯';

  @override
  String get feedbackPublicNotice => '内容会匿名公开在 GitHub，请勿填写个人信息';

  @override
  String get feedbackBody => '遇到的问题或想要的功能，都可以告诉我们';

  @override
  String get feedbackCategoryBug => '问题';

  @override
  String get feedbackCategoryIdea => '建议';

  @override
  String get feedbackCategoryOther => '其他';

  @override
  String get feedbackHint => '请描述你遇到的问题或建议';

  @override
  String get feedbackSubmitFailed => '提交失败，请稍后重试';

  @override
  String get feedbackSuccess => '已收到，感谢反馈';

  @override
  String get aboutProductName => '私人秘书';

  @override
  String get aboutTagline => '您的智能日程管理助手';

  @override
  String get aboutVersion => '应用版本';

  @override
  String get aboutUpdated => '更新日期';

  @override
  String get aboutUpdatedValue => '2026年12月';

  @override
  String get aboutSectionProduct => '产品介绍';

  @override
  String get aboutProductBody =>
      '私人秘书是一款以自然语言对话为核心的智能日程管理应用。您只需用日常语言告诉助手您的计划，它便会自动拆解任务、合理安排时间，并同步到您的系统日历。\n\n无论是年度目标、项目计划还是今天的待办事项，私人秘书都能帮您从容应对。';

  @override
  String get aboutSectionFeatures => '核心功能';

  @override
  String get aboutSectionContact => '联系我们';

  @override
  String get aboutContactEmail => '联系邮箱';

  @override
  String get aboutCopyright => '© 2026 我的秘书开源项目  保留所有权利';

  @override
  String get aboutFeatureNatural => '自然语言';

  @override
  String get aboutFeatureNaturalHint => '用日常对话管理任务';

  @override
  String get aboutFeatureBreakdown => 'AI 拆解';

  @override
  String get aboutFeatureBreakdownHint => '自动分解复杂目标';

  @override
  String get aboutFeatureCalendar => '日历同步';

  @override
  String get aboutFeatureCalendarHint => '任务同步系统日历';

  @override
  String get aboutFeatureVoice => '语音交互';

  @override
  String get aboutFeatureVoiceSwipeHint => '按住说话，上滑发送';

  @override
  String get legalLoadFailed => '加载失败，请检查网络连接';

  @override
  String get legalAndSpaced => ' 和 ';

  @override
  String get legalReconfirmTitle => '协议更新';

  @override
  String get legalReconfirmBody => '我们更新了用户协议和隐私政策，请重新阅读并确认。';

  @override
  String get legalReconfirmRead => '请阅读：';

  @override
  String get legalReconfirmAgree => '我已阅读并同意';

  @override
  String get legalReconfirmSubmit => '确认并继续';

  @override
  String get legalReconfirmFailed => '操作失败，请重试';

  @override
  String get onboardingTitle => '基础设置';

  @override
  String get onboardingTimezoneTitle => '确认时区';

  @override
  String get onboardingTimezoneHint => '确保你的日程安排时间准确';

  @override
  String get onboardingTzShanghai => '亚洲/上海（中国标准时间）';

  @override
  String get onboardingTzHongKong => '亚洲/香港';

  @override
  String get onboardingGreetingTitle => '设置问候时间';

  @override
  String get onboardingGreetingHint => '助手会在合适的时间主动为你打招呼';

  @override
  String get onboardingMorningLabel => '晨间问候阈值（最早触发时间）';

  @override
  String get onboardingNightLabel => '晚间总结时段（开始时间）';

  @override
  String get onboardingScheduleTitle => '设置时间段';

  @override
  String get onboardingScheduleHint => '自动排期时将默认避开这两个时段（除非你明确指定）';

  @override
  String get onboardingSleepPeriod => '睡眠时段';

  @override
  String get onboardingWorkPeriod => '工作时段';

  @override
  String get onboardingPeriodStart => '开始';

  @override
  String get onboardingPeriodEnd => '结束';

  @override
  String get onboardingCalendarTitle => '开启日历同步';

  @override
  String get onboardingCalendarHint => '每天打开 App 时，自动将当天任务同步到系统日历，无需手动设置';

  @override
  String get onboardingCalendarPermTitle => '系统日历写入权限';

  @override
  String get onboardingCalendarPermHint => '仅用于写入当天任务，不会读取你的其他日历内容';

  @override
  String get onboardingCalendarGranted => '已授权 ✓';

  @override
  String get onboardingCalendarGrant => '授权日历权限';

  @override
  String get onboardingReminderHint => '任务开始时发一条通知，只显示任务标题';

  @override
  String get onboardingReminderEnabled => '已开启 ✓';

  @override
  String get onboardingReminderEnable => '开启任务提醒';

  @override
  String get onboardingNext => '下一步';

  @override
  String get onboardingFinish => '完成设置';

  @override
  String get onboardingSkipHint => '你可以稍后在\"我的\"页面重新开启此权限';

  @override
  String get assistantAvatarSuit1 => '短发眼镜';

  @override
  String get assistantAvatarSuit2 => '直发';

  @override
  String get assistantAvatarSuit3 => '丸子头';

  @override
  String get assistantAvatarSuit4 => '中长发';

  @override
  String get assistantAvatarSuit5 => '男士眼镜';

  @override
  String get assistantAvatarSuit6 => '男士短发';

  @override
  String get assistantAvatarSuit7 => '男士微卷';

  @override
  String get assistantAvatarSuit8 => '长卷发';

  @override
  String get assistantAvatarLine1 => '线条·圆框';

  @override
  String get assistantAvatarLine2 => '线条·清爽';

  @override
  String get assistantAvatarLine3 => '线条·眼镜';

  @override
  String get assistantAvatarLine4 => '线条·柔和';

  @override
  String get assistantAvatarNeutral1 => '中性·碎发';

  @override
  String get assistantAvatarNeutral2 => '中性·圆框';

  @override
  String get assistantAvatarNeutral3 => '中性·黑框';

  @override
  String get assistantAvatarBrand => '星光气泡';

  @override
  String get assistantAvatarIconBriefcase => '公文包';

  @override
  String get assistantAvatarIconClock => '时钟';

  @override
  String get assistantAvatarIconPen => '钢笔';

  @override
  String get assistantAvatarIconLaptop => '笔记本电脑';

  @override
  String get userAvatarOwner1 => '短发';

  @override
  String get userAvatarOwner2 => '卷发圆框';

  @override
  String get userAvatarOwner3 => '齐刘海波波头';

  @override
  String get userAvatarOwner4 => '银发黑框';

  @override
  String get userAvatarOwner5 => '蓝西装';

  @override
  String get userAvatarOwner6 => '灰西装眼镜';

  @override
  String get userAvatarOwner7 => '长发浅灰西装';

  @override
  String get userAvatarOwner8 => '翻领毛衣';

  @override
  String get userAvatarOwner9 => '墨镜';

  @override
  String get userAvatarOwner10 => '波波头墨镜';

  @override
  String get userAvatarOwner11 => '银发墨镜';

  @override
  String get userAvatarOwner12 => '方框墨镜';

  @override
  String get avatarPickUser => '选择我的头像';

  @override
  String get avatarPickAi => '选择秘书头像';

  @override
  String get billingPageTitle => '充值';

  @override
  String get billingSelectPackage => '选择套餐';

  @override
  String get billingPackagesFailedRetry => '套餐加载失败，点击重试';

  @override
  String get billingCurrentBalance => '当前余额';

  @override
  String get billingAlipayIcon => '支';

  @override
  String get billingPaymentMethod => '支付方式：支付宝';

  @override
  String get billingPayButton => '支付宝支付';

  @override
  String billingPayButtonWithPackage(String price, int points) {
    return '支付宝支付  ¥$price（$points 点）';
  }

  @override
  String billingBalance(int balance) {
    return '$balance 点';
  }

  @override
  String billingEstimatedReplies(int count) {
    return '≈ $count 条 AI 回复';
  }

  @override
  String get billingRecordsTitle => '充值记录';

  @override
  String get billingRecordsSubtitle => '最近 10 条';

  @override
  String get billingRecordsFailedRetry => '充值记录加载失败，点击重试';

  @override
  String get billingRecordsEmpty => '还没有充值记录';

  @override
  String billingRecordLine(String amount, int points) {
    return '¥$amount · $points 点';
  }

  @override
  String get billingStatusPaid => '已付款';

  @override
  String get billingStatusRefunding => '退款中';

  @override
  String get billingStatusRefunded => '已退款';

  @override
  String get billingBlockUsed => '点数已被使用，不能退款';

  @override
  String get billingRefundExpired => '已超过两个月，不能退款';

  @override
  String get billingBlockUnsupportedChannel => '这笔订单暂不支持退款';

  @override
  String get billingBlockDefault => '暂时不能退款';

  @override
  String get billingExplanationTitle => '计费说明';

  @override
  String get billingExplainPoint1 => '每次 AI 回复按实际内容自动扣点';

  @override
  String get billingExplainPoint2 => '点数永久有效，不会过期';

  @override
  String get billingExplainPoint3 => '新用户注册即赠 50 点';

  @override
  String get billingRefundRulesTitle => '退款规则';

  @override
  String get billingConfirmingPayment => '正在确认支付结果…';

  @override
  String get billingConfirmingHint => '最长约 1 分钟，请不要退出';

  @override
  String billingAdded(int points) {
    return '点数已到账，已获得 $points 点';
  }

  @override
  String billingTopUpSuccess(int points) {
    return '充值成功，已获得 $points 点';
  }

  @override
  String get billingPaymentCancelled => '已取消支付';

  @override
  String get billingPaymentFailed => '支付没有成功，请重试';

  @override
  String get billingAlipayNotInstalled => '没有检测到支付宝，请先安装支付宝后再充值';

  @override
  String get billingPaymentPending => '支付结果还在确认中。如果你已经付款，点数会在确认后自动到账';

  @override
  String get billingNotAvailable => '暂未开放';

  @override
  String billingRefundDone(String amount) {
    return '退款成功：¥$amount 将退回你的支付宝账户';
  }

  @override
  String get billingRefundPending => '退款正在处理，到账后会更新记录';

  @override
  String get billingRefundFailed => '退款失败，请稍后重试';

  @override
  String get billingApplyRefund => '申请退款';

  @override
  String get billingConfirmRefund => '确认退款';

  @override
  String billingRefundConfirmAmount(String amount) {
    return '退款 ¥$amount，款项退回你的原支付宝账户。';
  }

  @override
  String billingRefundConfirmDeduct(int points) {
    return '将扣回这笔订单的 $points 点，退款后不能恢复。';
  }

  @override
  String get billingLabelRecommended => '推荐';

  @override
  String get billingLabelBestValue => '最划算';

  @override
  String get billingDefaultPackage => '充值';

  @override
  String billingPackagePoints(int points) {
    return '$points 点';
  }

  @override
  String get billingOrderFailed => '下单失败，请稍后重试';

  @override
  String get billingTopUpFailed => '充值失败，请稍后重试';

  @override
  String get refundRule1 => '付款后两个月内，且这笔充值的点数一点都没用过，才能整笔退款。';

  @override
  String get refundRule2 => '退款金额为这笔订单的实际支付金额，退回原支付宝账户。';

  @override
  String get refundRule3 => '赠送的点数不能退款，也不计入可退金额。';

  @override
  String get refundRule4 => '点数先使用赠送的，再按充值时间由早到晚使用。';

  @override
  String get pluginsTitle => '插件';

  @override
  String get pluginsEmpty => '还没有安装插件';

  @override
  String get pluginsAll => '全部插件';

  @override
  String get pluginsManage => '管理插件';

  @override
  String get pluginsInstalledTitle => '已安装的插件';

  @override
  String pluginsInstalledCount(int count) {
    return '$count 个插件';
  }

  @override
  String get pluginInstall => '安装';

  @override
  String get pluginInstalled => '已安装';

  @override
  String get pluginOpen => '打开';

  @override
  String get pluginStartPractice => '开始练';

  @override
  String get pluginUninstall => '卸载';

  @override
  String pluginUninstallTitle(String name) {
    return '卸载 $name';
  }

  @override
  String get pluginUninstallConfirm => '卸载后，这个插件为你保存的数据会被删除';

  @override
  String get pluginUninstallConfirmPlan => '卸载后不会删除已经排好的任务，之后按普通目标继续排';

  @override
  String get pluginNeedsAccount => '需要连接账号';

  @override
  String get pluginKindPlan => '方案';

  @override
  String get pluginDataLocation => '数据存在哪';

  @override
  String get pluginWillDo => '它会';

  @override
  String get pluginCannotDo => '它碰不到';

  @override
  String get pluginDailyCardLabel => '每日卡片';

  @override
  String get pluginOpenPlugin => '打开插件';

  @override
  String get pluginChartEmpty => '没记';

  @override
  String get pluginChartDone => '做了';

  @override
  String get pluginChartNotDone => '没做';

  @override
  String get linkOpenFailed => '打不开这个链接';

  @override
  String pluginConnect(String service) {
    return '同意并连接$service';
  }

  @override
  String pluginConnected(String service) {
    return '已连接$service';
  }

  @override
  String get pluginKeyHowTo => '怎么拿到密钥';

  @override
  String pluginKeyOpenPage(String service) {
    return '打开$service取密钥的页面';
  }

  @override
  String get pluginKeyHint => '密钥只在这一页填，不要发到聊天里。它会加密保存，断开连接就删掉。';

  @override
  String get pluginKeyRefreshFailed => '密钥已保存，但状态没刷新出来，请稍后重新打开这一页。';

  @override
  String get pluginDisconnect => '断开连接';

  @override
  String pluginDisconnectConfirm(String service) {
    return '断开后秘书不能再读写你在$service里的内容，已经存进去的不会被删除。要彻底取消授权，请到$service里操作。';
  }

  @override
  String pluginNeedsReauthWarning(String service) {
    return '授权已失效，需要重新连接$service';
  }

  @override
  String get pluginStatusConnected => '已连接';

  @override
  String get pluginStatusNotConnected => '未连接';

  @override
  String get pluginStatusNeedsReauth => '需要重新连接';

  @override
  String get pluginBuilderNew => '新建插件';

  @override
  String get pluginTagMine => '我建的';

  @override
  String get pluginTagNeedsFix => '需要修改';

  @override
  String get pluginEdit => '编辑';

  @override
  String get pluginDelete => '删除';

  @override
  String get pluginDeleteConfirm => '删除后，这个插件和它记下的内容都会删除';

  @override
  String get pluginDeletePlanNote => '已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声';

  @override
  String get pluginBuilderTitleNew => '新建插件';

  @override
  String get pluginBuilderTitleEdit => '编辑插件';

  @override
  String get pluginBuilderPrev => '上一步';

  @override
  String get pluginBuilderNext => '下一步';

  @override
  String get pluginBuilderSave => '保存';

  @override
  String get pluginBuilderSaving => '正在保存…';

  @override
  String get pluginBuilderPurposeTitle => '你想让它帮你做什么？';

  @override
  String get pluginBuilderFirstStep => '第 1 步';

  @override
  String get pluginBuilderResultTitle => '建好以后是这样';

  @override
  String get pluginBuilderMore => '更多设置';

  @override
  String get pluginBuilderPartBasics => '名字和图标';

  @override
  String get pluginBuilderPartSaves => '要记的';

  @override
  String get pluginBuilderSavesYes => '要记东西';

  @override
  String get pluginBuilderSavesNo => '不记东西';

  @override
  String get pluginBuilderUsesSaves => '这一项要用到记下的东西';

  @override
  String get pluginBuilderPartDoes => '秘书会做什么';

  @override
  String get pluginBuilderDoesSave => '记一条';

  @override
  String get pluginBuilderDoesRecent => '告诉我最近的';

  @override
  String get pluginBuilderDoesWrite => '按我的要求写';

  @override
  String get pluginBuilderDoesPlan => '整理成任务';

  @override
  String pluginBuilderAddDoes(int max) {
    return '＋ 再加一项（最多 $max 项）';
  }

  @override
  String pluginBuilderWithRecent(int days) {
    return '带上最近 $days 天记过的';
  }

  @override
  String get pluginBuilderSayHint => '你会怎么说';

  @override
  String get pluginBuilderWithStored => '带上存着的全部内容';

  @override
  String get pluginBuilderPartDaily => '每天给我一张';

  @override
  String get pluginBuilderCardNone => '不给';

  @override
  String get pluginBuilderCardSummary => '昨天和这周的数';

  @override
  String get pluginBuilderCardOwn => '我写好的一批';

  @override
  String get pluginBuilderCardAi => 'AI 每天现写';

  @override
  String get pluginBuilderPartPage => '点开插件看到什么';

  @override
  String get pluginBuilderSeeSaved => '记过的内容';

  @override
  String get pluginBuilderSeeLines => '我写好的内容';

  @override
  String get pluginBuilderSeeText => '一段说明';

  @override
  String get pluginBuilderSeeIntro => '只有简介';

  @override
  String get pluginBuilderPageTextHint => '写给自己看的说明';

  @override
  String get pluginBuilderFix => '去改';

  @override
  String get pluginBuilderSceneChat => '平时聊天时';

  @override
  String get pluginBuilderSceneStore => '想到一件事时';

  @override
  String get pluginBuilderSceneDaily => '每天第一次打开聊天时';

  @override
  String get pluginBuilderSceneDailyNote => '今天没看到的话，从明天开始';

  @override
  String get pluginBuilderScenePageLog => '想翻以前的记录时';

  @override
  String get pluginBuilderScenePageInbox => '想看还有什么没安排时';

  @override
  String get pluginBuilderScenePageLines => '想看全部内容时';

  @override
  String get pluginBuilderScenePageOther => '点开插件时';

  @override
  String pluginBuilderScenePageNote(String name) {
    return '点聊天页左上角的按钮，再点\"$name\"';
  }

  @override
  String get pluginBuilderSceneOrganize => '想安排时';

  @override
  String pluginBuilderAlsoAsk(String text) {
    return '也可以问\"$text\"';
  }

  @override
  String pluginBuilderSayWith(String say, String material) {
    return '$say：$material';
  }

  @override
  String get pluginBuilderDone => '改好了';

  @override
  String get pluginBuilderExamplesHint => '点一个现成的，改改就行';

  @override
  String get pluginBuilderReady => '图标、颜色、简介已经配好';

  @override
  String get pluginBuilderChange => '改';

  @override
  String get pluginBuilderCollapse => '收起';

  @override
  String get pluginBuilderFieldsTitle => '每次记什么';

  @override
  String get pluginBuilderFieldHint => '比如：个数';

  @override
  String get pluginBuilderFieldHintText => '比如：想法';

  @override
  String get pluginBuilderFieldHintBoolean => '比如：早起';

  @override
  String get pluginBuilderFieldHintChoice => '比如：花在哪';

  @override
  String get pluginBuilderUnitHint => '单位，可以不写';

  @override
  String get pluginBuilderOptionsHint => '选项，用逗号分开';

  @override
  String get pluginBuilderAggSum => '加起来';

  @override
  String get pluginBuilderAggLatest => '只看最近一次';

  @override
  String pluginBuilderAddItem(int max) {
    return '＋ 再记一项（最多 $max 项）';
  }

  @override
  String get pluginBuilderTalkTitle => '你会怎么跟秘书说？';

  @override
  String get pluginBuilderSaySave => '记的时候';

  @override
  String get pluginBuilderSayAsk => '问的时候';

  @override
  String get pluginBuilderTalkHint => '替你写好了，改成你平时的说法就行。说类似的话它也听得懂';

  @override
  String get pluginBuilderTalkOld => '以前设好的还在用。写一句平时的说法，就改成听这句';

  @override
  String get pluginBuilderSayStore => '想到一件事时，说';

  @override
  String get pluginBuilderSayPlan => '想安排时，说';

  @override
  String get pluginBuilderInboxHint => '都替你写好了，不想改就直接下一步';

  @override
  String get pluginBuilderGlanceTitle => '每天要不要看一眼？';

  @override
  String get pluginBuilderGlance => '每天第一次打开聊天时，告诉我昨天和这周的数';

  @override
  String get pluginBuilderSourceTitle => '每天的内容从哪来？';

  @override
  String get pluginBuilderSourceOwn => '我自己写好一批';

  @override
  String get pluginBuilderSourceOwnHint => '每天出一条，出完从头再来。不扣点';

  @override
  String get pluginBuilderSourceAi => '让 AI 每天现写';

  @override
  String get pluginBuilderSourceAiHint => '你说清楚要什么，它每天写一条新的。每天约 1 点';

  @override
  String get pluginBuilderLinesTitle => '把内容写进来';

  @override
  String get pluginBuilderLinesHint => '一行一条';

  @override
  String pluginBuilderLinesCount(int count) {
    return '一行一条。写了 $count 条，够 $count 天';
  }

  @override
  String get pluginBuilderOrderTitle => '怎么出';

  @override
  String get pluginBuilderOrderShuffled => '打乱';

  @override
  String get pluginBuilderRequestTitle => '你想让它写什么？';

  @override
  String get pluginBuilderRequestHint => '比如：写一句给上班族打气的话，30 个字以内';

  @override
  String pluginBuilderRequestDailyNote(int count, int max) {
    return '$count/$max，每天按这个写，不和前几天重复';
  }

  @override
  String get pluginBuilderRequestLabel => '你的要求';

  @override
  String pluginBuilderRequestNote(int count, int max) {
    return '$count/$max，以后每次都按这个写';
  }

  @override
  String get pluginBuilderTryTitle => '先试一次？（可以跳过）';

  @override
  String get pluginBuilderTry => '试写一次（约 1 点）';

  @override
  String get pluginBuilderTrying => '正在写…';

  @override
  String get pluginBuilderTryAgain => '不满意就回上一步改要求，再试一次';

  @override
  String get pluginBuilderTryAgainHere => '不满意就改改要求，再试一次';

  @override
  String get pluginBuilderMaterialHint => '给它一段内容，比如这周做了什么';

  @override
  String get pluginBuilderCantCreate => '你还不能新建插件';

  @override
  String pluginBuilderFull(int max) {
    return '最多建 $max 个插件，先删掉一个再来';
  }

  @override
  String pluginBuilderMissing(String items) {
    return '还差：$items';
  }

  @override
  String get pluginBuilderNeedName => '写一下名字';

  @override
  String get pluginBuilderNeedGlyph => '图标上的字';

  @override
  String get pluginBuilderNeedIntro => '写一句简介';

  @override
  String get pluginBuilderNeedFields => '写一下每次记什么';

  @override
  String get pluginBuilderNeedSaves => '选上\"要记东西\"，或者去掉要用到它的几项';

  @override
  String get pluginBuilderNeedOptions => '写几个选项';

  @override
  String get pluginBuilderNeedTalk => '写一句你会怎么说';

  @override
  String get pluginBuilderNeedRequest => '写一句要求';

  @override
  String get pluginBuilderNeedLines => '至少写一条内容';

  @override
  String get pluginBuilderNeedPageText => '写一段说明';

  @override
  String get pluginBuilderNeedAnything => '至少选一样它要做的事';

  @override
  String get pluginBuilderDuplicate => '和别的重名了';

  @override
  String pluginBuilderTooManyItems(int max) {
    return '每次最多记 $max 项';
  }

  @override
  String pluginBuilderTooManyDoes(int max) {
    return '秘书最多做 $max 件事';
  }

  @override
  String get pluginBuilderWhenTooLong => '有一项以前写的\"什么时候用\"太长了，改一下\"你会怎么说\"就好';

  @override
  String get pluginBuilderTooFewOptions => '至少写两个选项';

  @override
  String get pluginBuilderOptionDuplicate => '有两个选项一样';

  @override
  String get pluginBuilderOptionLocked => '已经有记录，原来的选项不能删改，只能加';

  @override
  String pluginBuilderLineTooLong(int n, int max) {
    return '第 $n 条太长了，最多 $max 个字';
  }

  @override
  String get pluginBuilderPageNeedsLines => '每天那张用你写好的内容时，这里才看得到';

  @override
  String pluginBuilderAutoIntroLog(String item) {
    return '说一句，就记下$item';
  }

  @override
  String get pluginBuilderAutoIntroLogEmpty => '说一句，就记下';

  @override
  String get pluginBuilderAutoIntroDaily => '每天给你一条';

  @override
  String get pluginBuilderAutoIntroDailyAi => '每天由 AI 写一条';

  @override
  String get pluginBuilderAutoIntroWrite => '按你的要求写，写好直接用';

  @override
  String get pluginBuilderAutoIntroInbox => '先存着，有空再安排';

  @override
  String pluginBuilderAutoSayText(String item) {
    return '记一下$item';
  }

  @override
  String pluginBuilderAutoSayNumber(String item, String unit) {
    return '记一下$item 10$unit';
  }

  @override
  String pluginBuilderAutoSayBoolean(String item) {
    return '记一下，$item了';
  }

  @override
  String pluginBuilderAutoSayChoice(String item, String option) {
    return '记一下$item：$option';
  }

  @override
  String pluginBuilderAutoAsk(String name) {
    return '最近$name怎么样';
  }

  @override
  String get pluginBuilderName => '名字';

  @override
  String get pluginBuilderIntro => '一句话简介';

  @override
  String get pluginBuilderGlyph => '图标上的字';

  @override
  String get pluginBuilderColor => '颜色';

  @override
  String pluginBuilderColorN(int n) {
    return '第 $n 种颜色';
  }

  @override
  String pluginBuilderTooLong(int max) {
    return '最多 $max 个字';
  }

  @override
  String get pluginBuilderFieldText => '文字';

  @override
  String get pluginBuilderFieldNumber => '数字';

  @override
  String get pluginBuilderFieldBoolean => '是/否';

  @override
  String get pluginBuilderFieldChoice => '选项';

  @override
  String get pluginBuilderPoolOrderSequential => '按顺序';

  @override
  String pluginBuilderTooManyOptions(int max) {
    return '最多 $max 个选项';
  }

  @override
  String pluginBuilderOptionTooLong(int max) {
    return '每个选项最多 $max 个字';
  }

  @override
  String pluginBuilderTooManyPool(int max) {
    return '最多 $max 条';
  }

  @override
  String get pluginAskTitle => '提醒';

  @override
  String get pluginAskHint => '回一句就行';

  @override
  String get pluginAskGone => '没找到这个提醒，插件可能已经卸载或者改过了';

  @override
  String get pluginBuilderNeedRemindTime => '加一个时间';

  @override
  String get pluginBuilderNeedRemindDay => '选一下哪几天';

  @override
  String get pluginBuilderNeedRemindText => '写一句到时候说什么';

  @override
  String pluginBuilderTooManyTimes(int max) {
    return '最多 $max 个时间';
  }

  @override
  String get pluginBuilderAutoIntroRemind => '到点叫你一声';

  @override
  String pluginBuilderAutoRemindNumber(String item) {
    return '今天$item多少？';
  }

  @override
  String pluginBuilderAutoRemindBoolean(String item) {
    return '今天$item了吗？';
  }

  @override
  String pluginBuilderAutoRemind(String name) {
    return '该记$name了，说一句就行';
  }

  @override
  String get pluginBuilderRemindTitle => '要不要到点提醒你？';

  @override
  String get pluginBuilderRemindSave => '到点提醒我记';

  @override
  String get pluginBuilderRemindLater => '不想要就关着，建好以后也能再加';

  @override
  String get pluginBuilderRemindTimes => '几点';

  @override
  String get pluginBuilderRemindAddTime => '＋ 再加一个时间';

  @override
  String get pluginBuilderRemindDays => '哪几天';

  @override
  String get pluginBuilderRemindEveryDay => '每天';

  @override
  String get pluginBuilderRemindWorkdays => '工作日';

  @override
  String get pluginBuilderRemindCustom => '自己选';

  @override
  String get pluginBuilderRemindDayNames => '一 二 三 四 五 六 日';

  @override
  String get pluginBuilderRemindText => '到时候说';

  @override
  String get pluginBuilderRemindPreview => '到时候手机上会显示';

  @override
  String get pluginBuilderRemindNow => '现在';

  @override
  String get pluginBuilderRemindCaution => '有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药';

  @override
  String get pluginReminderNoAccess => '没有通知权限，这台手机到点不会响';

  @override
  String get pluginReminderAllow => '去开启';

  @override
  String get pluginReminderTestAccount => '测试账户不发通知';

  @override
  String get pluginBuilderRemindTimeTitle => '什么时候叫你？';

  @override
  String get pluginBuilderPartRemind => '到点提醒';

  @override
  String get pluginBuilderRemindMe => '到点提醒我';

  @override
  String get pluginBuilderSceneRemind => '到点提醒你时';

  @override
  String get pluginBuilderSceneRemindNote => '点开，回一句就行';

  @override
  String get pluginBuilderPlanTitle => '你想练什么？';

  @override
  String get pluginBuilderPlanHint => '想练什么、现在什么水平、一周能练几次';

  @override
  String get pluginBuilderPlanDraft => '让 AI 起草计划（约 1 点）';

  @override
  String get pluginBuilderPlanDrafting => '正在起草，要等一会儿…';

  @override
  String get pluginBuilderPlanRedraft => '重新起草（约 1 点），会换掉现在这份';

  @override
  String get pluginBuilderPlanOwn => '也可以自己一项一项写';

  @override
  String get pluginBuilderNeedPlan => '让 AI 起草，或者自己写';

  @override
  String get pluginBuilderPlanLook => '看看这份计划';

  @override
  String pluginBuilderPlanWeeks(int from, int to) {
    return '第 $from–$to 周';
  }

  @override
  String pluginBuilderPlanWeek(int from) {
    return '第 $from 周';
  }

  @override
  String pluginBuilderPlanPractice(String title, String times, int minutes) {
    return '$title，每周 $times 次，每次 $minutes 分钟';
  }

  @override
  String pluginBuilderPlanGoal(String text) {
    return '练到：$text';
  }

  @override
  String get pluginBuilderPlanStageName => '这一段叫什么';

  @override
  String get pluginBuilderPlanStageWeeks => '练几周';

  @override
  String pluginBuilderPlanWeekCount(int count) {
    return '$count 周';
  }

  @override
  String get pluginBuilderPlanWhat => '练什么';

  @override
  String pluginBuilderPlanTimes(int count) {
    return '每周 $count 次';
  }

  @override
  String pluginBuilderPlanMinutes(int count) {
    return '每次 $count 分钟';
  }

  @override
  String get pluginBuilderPlanHow => '怎么练（可以不写）';

  @override
  String get pluginBuilderPlanOutcome => '练到什么程度';

  @override
  String pluginBuilderPlanAddPractice(int max) {
    return '＋ 再加一项练习（最多 $max 项）';
  }

  @override
  String pluginBuilderPlanAddStage(int max) {
    return '＋ 再加一段（最多 $max 段）';
  }

  @override
  String get pluginBuilderPlanRemoveStage => '删掉这一段';

  @override
  String get pluginBuilderPlanDraftNote => '这是 AI 写的草稿，改成适合你的。量力而行，有伤病先问医生';

  @override
  String get pluginBuilderPlanOwnNote => '量力而行，有伤病先问医生';

  @override
  String pluginBuilderPlanEditNote(String name) {
    return '已经排好的练习不变，以后新排的用新的计划。练完的段也留着，删了后面的会提前。想马上都换成新的，对秘书说\"重新排一下$name\"';
  }

  @override
  String get pluginBuilderPlanStart => '想开始时，说';

  @override
  String pluginBuilderAutoPlanStart(String name) {
    return '开始练$name';
  }

  @override
  String pluginBuilderAutoPlanStartShort(String name) {
    return '开始$name';
  }

  @override
  String pluginBuilderAutoIntroPlan(int weeks, String times) {
    return '一共 $weeks 周，每周 $times 次';
  }

  @override
  String get pluginBuilderNeedPlanStageName => '写一下这一段叫什么';

  @override
  String get pluginBuilderNeedPlanPractice => '写一下练什么';

  @override
  String get pluginBuilderNeedPlanOutcome => '写一下练到什么程度';

  @override
  String pluginBuilderPlanTooOften(int max) {
    return '一周最多练 $max 次';
  }

  @override
  String pluginBuilderPlanTooLong(int max) {
    return '一共最多 $max 周';
  }

  @override
  String get pluginBuilderScenePlan => '想开始的时候';

  @override
  String get pluginBuilderScenePlanNote => '说行之前不会建任务，后面几周夜里接着排';

  @override
  String get pluginBuilderPartPlan => '练习计划';

  @override
  String get pluginBuilderPlanAdd => '＋ 加一份练习计划';

  @override
  String get pluginBuilderPlanRemove => '不要这份计划';

  @override
  String get pluginReminderOnThisPhone => '到点在这台手机提醒我';

  @override
  String get pluginReminderFull => '这台手机上的提醒满了，这个不会响。少设几个别的就行';

  @override
  String get pluginMarketTabMine => '我的插件';

  @override
  String get pluginMarketTabMarket => '市场';

  @override
  String get pluginMarketSearch => '搜插件名、简介、作者';

  @override
  String get pluginMarketEmpty => '市场里还没有插件';

  @override
  String get pluginMarketNoMatches => '没找到';

  @override
  String pluginMarketAuthor(String name) {
    return '作者：$name';
  }

  @override
  String get pluginMarketReview => '审核';

  @override
  String pluginMarketReviewSubtitle(int pending, int reports) {
    return '待审核 $pending · 问题反映 $reports';
  }

  @override
  String get pluginMarketSectionTitle => '插件市场';

  @override
  String get pluginMarketStatusNone => '还没上架';

  @override
  String get pluginMarketStatusInReview => '审核中';

  @override
  String get pluginMarketStatusListed => '已上架';

  @override
  String get pluginMarketStatusListedNewVersion => '已上架，新版审核中';

  @override
  String get pluginMarketStatusDelisted => '已下架';

  @override
  String pluginMarketStatusBlocked(String reason) {
    return '被下架：$reason';
  }

  @override
  String pluginMarketRejectReason(String reason) {
    return '没通过：$reason';
  }

  @override
  String get pluginMarketSubmit => '申请上架';

  @override
  String get pluginMarketSubmitNewVersion => '提交新版本';

  @override
  String get pluginMarketWithdraw => '撤回申请';

  @override
  String get pluginMarketUnlist => '下架';

  @override
  String get pluginMarketAuthorNameLabel => '作者名（别人看得到）';

  @override
  String get pluginMarketSubmitHint => '通过后，别人能看到插件里的全部文字。不要写个人信息。';

  @override
  String get pluginMarketSubmitButton => '提交';

  @override
  String get pluginMarketUnlistConfirm => '下架后市场里看不到了，已经装了的人照常能用。';

  @override
  String get pluginMarketDelisted => '已下架，不会再更新';

  @override
  String pluginMarketBlocked(String reason) {
    return '已下架，暂停使用：$reason';
  }

  @override
  String get pluginMarketBlockedNoReason => '已下架，暂停使用';

  @override
  String get pluginMarketReport => '反映问题';

  @override
  String get pluginMarketReportHint => '哪里有问题？只有审核的人看得到';

  @override
  String get pluginMarketReported => '已收到';

  @override
  String get pluginMarketDeleteNote => '市场上的也会一起下架，装了的人照常能用。';

  @override
  String get reviewTitle => '目标与复盘';

  @override
  String get reviewPreviousMonth => '上个月';

  @override
  String get reviewNextMonth => '下个月';

  @override
  String get reviewSoFar => '到今天为止';

  @override
  String reviewTotal(int planned, int done) {
    return '安排 $planned 件，打勾 $done 件';
  }

  @override
  String reviewPercent(int percent) {
    return '$percent%';
  }

  @override
  String get reviewHintNow => '今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。';

  @override
  String get reviewHintPast => '做了但忘了打勾的，去日历补上，这里会跟着变。';

  @override
  String get reviewPeriodsTitle => '什么时候最容易做完';

  @override
  String get reviewMorning => '早上';

  @override
  String get reviewMorningHours => '12 点前';

  @override
  String get reviewAfternoon => '下午';

  @override
  String get reviewAfternoonHours => '12 到 18 点';

  @override
  String get reviewEvening => '晚上';

  @override
  String get reviewEveningHours => '18 点后';

  @override
  String get reviewUntimed => '没定时间';

  @override
  String reviewCount(int done, int planned) {
    return '$done / $planned 件';
  }

  @override
  String reviewPeriodSpoken(String period, int planned, int done, int percent) {
    return '$period，安排 $planned 件，打勾 $done 件，$percent%';
  }

  @override
  String reviewPeriodWithHours(String period, String hours) {
    return '$period（$hours）';
  }

  @override
  String get reviewPostponedTitle => '延期最多的';

  @override
  String reviewPostponedLine(String date, int count) {
    return '原定 $date · 延期 $count 次';
  }

  @override
  String reviewPostponedLineDone(String date, int count) {
    return '原定 $date · 延期 $count 次 · 已打勾';
  }

  @override
  String get reviewEmpty => '这个月没有可以复盘的任务';

  @override
  String get reviewEmptyHint => '过了原定日子的任务，或者打了勾的任务，才会算进来';

  @override
  String reviewGoalsTitle(int achieved, int total) {
    return '这个月的目标 · 达成 $achieved / $total';
  }

  @override
  String get reviewGoalsTitleNone => '这个月的目标';

  @override
  String get reviewGoalsHint =>
      '这个月还没有定目标。在下面跟秘书说一个，比如「月底前读完 2 本书」，到期了在这里看达成没有。';

  @override
  String get reviewGoalYear => '年目标';

  @override
  String get reviewGoalMonth => '月目标';

  @override
  String get reviewGoalWeek => '周目标';

  @override
  String reviewGoalLine(String level, String date) {
    return '$level · 到 $date';
  }

  @override
  String reviewGoalLineNote(String level, String date, String note) {
    return '$level · 到 $date · $note';
  }

  @override
  String get reviewGoalAchieved => '达成了';

  @override
  String get reviewGoalMissed => '没做到';

  @override
  String get reviewGoalUnconfirmed => '还没确认';

  @override
  String get reviewGoalOngoing => '进行中';

  @override
  String reviewGoalsUnconfirmed(int count) {
    return '有 $count 个还没确认，点「达成了」或「没做到」标一下。';
  }

  @override
  String reviewGoalsMore(int count) {
    return '还有 $count 个没有列出来';
  }

  @override
  String get reviewAdviceTitle => '秘书的建议';

  @override
  String get reviewAdviceIntro => '看着这个月的数字和目标，写几条下个月怎么安排。';

  @override
  String get reviewAdviceWrite => '让秘书写几句';

  @override
  String get reviewAdviceWriting => '正在写…';

  @override
  String get reviewAdviceCost => '写一次通常扣 1 点，写好就存下来，再打开不扣点。';

  @override
  String get reviewAdviceOutdated => '写完以后数字变了，可以重写。';

  @override
  String get reviewAdviceRewrite => '重写';

  @override
  String get settingsSectionPlan => '日程';

  @override
  String get settingsReviewHint => '定目标，看完成情况';

  @override
  String get remoteEntry => '接一个外部服务';

  @override
  String get remoteEntryHint => '别人做好的服务（MCP），填地址就能用';

  @override
  String get remoteIntro => '代码在对方的服务器上运行，我们没有审核过它。密钥只用来访问这个地址。';

  @override
  String get remoteUrl => '服务地址';

  @override
  String get remoteAuthNone => '不用密钥';

  @override
  String get remoteAuthBearer => 'Bearer 密钥';

  @override
  String get remoteAuthHeader => '自定义请求头';

  @override
  String get remoteHeader => '请求头名字';

  @override
  String get remoteKey => '密钥';

  @override
  String get remoteList => '列出功能';

  @override
  String get remoteListing => '正在连接…';

  @override
  String get remoteNoTools => '这个服务没有能用的功能';

  @override
  String get remotePick => '选功能（最多 5 个）';

  @override
  String get remoteReadOnly => '只读';

  @override
  String get remoteWrites => '会改对方数据';

  @override
  String get remoteName => '名字';

  @override
  String get remoteGlyph => '图标上的字';

  @override
  String get remoteTry => '试一次';

  @override
  String get remoteTryHint => '会真的调用对方，按用量扣点';

  @override
  String get remoteTrying => '正在试…';

  @override
  String get remoteSave => '保存';

  @override
  String get remoteNotAllowed => '你还不能接外部服务';

  @override
  String get remoteAuthQuery => '写在网址里';

  @override
  String get remoteParam => '参数名（如 key、ak）';

  @override
  String get remoteUrlQuery => '把问号后面的部分删掉，密钥填到密钥框里，密钥方式选「写在网址里」';

  @override
  String get remoteUnmarked => '对方没标，按会改数据算';

  @override
  String get remoteMark => '这个只是查东西（标错了，秘书可能在你没要求时改对方的数据）';

  @override
  String get reviewViewWeek => '周';

  @override
  String get reviewViewMonth => '月';

  @override
  String get reviewViewQuarter => '季';

  @override
  String get reviewViewYear => '年';

  @override
  String get reviewPrevWeek => '上一周';

  @override
  String get reviewNextWeek => '下一周';

  @override
  String get reviewPrevQuarter => '上一季';

  @override
  String get reviewNextQuarter => '下一季';

  @override
  String get reviewPrevYear => '上一年';

  @override
  String get reviewNextYear => '下一年';

  @override
  String get reviewSoFarWeek => '到今天为止';

  @override
  String get reviewSoFarQuarter => '到今天为止';

  @override
  String get reviewSoFarYear => '到今天为止';

  @override
  String reviewWeekTitle(String start, String end) {
    return '$start – $end';
  }

  @override
  String reviewQuarterTitle(int year, int quarter) {
    return '$year年第$quarter季度';
  }

  @override
  String get reviewEmptyWeek => '这周没有可以复盘的任务';

  @override
  String get reviewEmptyQuarter => '这一季没有可以复盘的任务';

  @override
  String get reviewEmptyYear => '这一年没有可以复盘的任务';

  @override
  String reviewGoalsTitleWeek(int achieved, int total) {
    return '这周的目标 · 达成 $achieved / $total';
  }

  @override
  String reviewGoalsTitleQuarter(int achieved, int total) {
    return '这一季的目标 · 达成 $achieved / $total';
  }

  @override
  String reviewGoalsTitleYear(int achieved, int total) {
    return '这一年的目标 · 达成 $achieved / $total';
  }

  @override
  String get reviewGoalsTitleWeekNone => '这周的目标';

  @override
  String get reviewGoalsTitleQuarterNone => '这一季的目标';

  @override
  String get reviewGoalsTitleYearNone => '这一年的目标';

  @override
  String get reviewGoalsHintWeek =>
      '这周还没有定目标。在下面跟秘书说一个，比如「这周跑步 2 次」，到期了在这里看达成没有。';

  @override
  String get reviewGoalsHintQuarter =>
      '这一季还没有定目标。在下面跟秘书说一个，比如「这一季考下驾照」，到期了在这里看达成没有。';

  @override
  String get reviewGoalsHintYear =>
      '今年还没有定目标。在下面跟秘书说一个，比如「今年读完 12 本书」，到期了在这里看达成没有。';

  @override
  String reviewGoalUpper(String title) {
    return '算在「$title」里 ›';
  }

  @override
  String reviewInsideQuarter(int achieved, int total) {
    return '里面的季目标 · 达成 $achieved / $total';
  }

  @override
  String reviewInsideMonth(int achieved, int total) {
    return '里面的月目标 · 达成 $achieved / $total';
  }

  @override
  String reviewInsideWeek(int achieved, int total) {
    return '里面的周目标 · 达成 $achieved / $total';
  }

  @override
  String reviewSkippedQuarter(int count) {
    return '还有 $count 个季目标';
  }

  @override
  String reviewSkippedMonth(int count) {
    return '还有 $count 个月目标';
  }

  @override
  String reviewSkippedWeek(int count) {
    return '还有 $count 个周目标';
  }

  @override
  String get reviewSkippedShow => '展开';

  @override
  String get reviewSkippedHide => '收起';

  @override
  String get reviewQuarter1 => '第一季';

  @override
  String get reviewQuarter2 => '第二季';

  @override
  String get reviewQuarter3 => '第三季';

  @override
  String get reviewQuarter4 => '第四季';

  @override
  String reviewChildUntil(String date) {
    return '到$date';
  }

  @override
  String get reviewStandaloneQuarter => '单独的季目标';

  @override
  String get reviewStandaloneMonth => '单独的月目标';

  @override
  String get reviewStandaloneWeek => '单独的周目标';

  @override
  String get reviewOverdueTitle => '之前到期还没确认';

  @override
  String get reviewLaterTitle => '以后到期';

  @override
  String get reviewGoalQuarter => '季目标';

  @override
  String get reviewGoalNoSplit => '不拆任务';

  @override
  String get reviewGoalNote => '原因（可不写）';

  @override
  String reviewGoalDropConfirm(int count) {
    return '记成「没做到」会一起删掉还没练的 $count 次练习，确定吗？';
  }

  @override
  String get reviewAdviceIntroWeek => '看着这周的数字和目标，写几条下周怎么安排。';

  @override
  String get reviewAdviceIntroQuarter => '看着这一季的数字和目标，写几条下一季怎么安排。';

  @override
  String get reviewAdviceIntroYear => '看着这一年的数字和目标，写几条下一年怎么安排。';

  @override
  String get inlineChatHintReviewWeek => '跟秘书说说这周…';

  @override
  String get inlineChatHintReviewQuarter => '跟秘书说说这一季…';

  @override
  String get inlineChatHintReviewYear => '跟秘书说说今年…';

  @override
  String get levelQuarter => '季';

  @override
  String get taskGoal => '目标';

  @override
  String get taskGoalEdit => '改';

  @override
  String get taskGoalEmpty => '还没算在任何目标里';

  @override
  String get taskGoalFromIt => '从它拆出来的';

  @override
  String get taskGoalPick => '选目标（最多 10 个）';

  @override
  String get taskGoalLockedWhy => '这是照计划排的练习，排它的目标不能去掉。';

  @override
  String taskGoalTooMany(int count) {
    return '最多 10 个，现在勾了 $count 个。去掉几个再保存。';
  }

  @override
  String get taskGoalOnlyCovering => '只列包含这一天的目标，别的目标跟秘书说。';

  @override
  String get taskGoalNoneCovering => '没有包含这一天的目标。要归到别的时间段的目标，直接跟秘书说。';

  @override
  String taskGoalLinked(int total, int done) {
    return '归到这个目标的事 $total 件，打勾 $done 件';
  }

  @override
  String get taskUpper => '算在哪个更大的目标里';

  @override
  String get taskUpperNone => '没有';

  @override
  String get taskUpperNoOptions => '没有可以选的更大目标';

  @override
  String get taskUpperPick => '选一个更大的目标';

  @override
  String get taskUpperHint => '只列级别更大、日期包含它到期那天的目标';

  @override
  String get taskUpperClear => '不算在任何目标里';

  @override
  String get reviewCategoriesTitle => '时间花在哪';

  @override
  String reviewCategoriesTotal(int count, String time) {
    return '打勾 $count 件 · $time，按计划时长算';
  }

  @override
  String reviewCategoriesUntimed(int count) {
    return '$count 件没写时长，只计件数';
  }

  @override
  String get reviewCategoriesByGoal => '按目标';

  @override
  String get reviewCategoriesByCategory => '按分类';

  @override
  String reviewTimeShared(int count) {
    return '有 $count 件事同时算在几个目标里，所以各目标加起来会比总时间多';
  }

  @override
  String reviewTimeGoalMore(String title, int count) {
    return '$title 等 $count 个';
  }

  @override
  String reviewCategoriesCount(int count) {
    return '$count 件';
  }

  @override
  String reviewCategoriesTotalCount(int count) {
    return '打勾 $count 件';
  }

  @override
  String reviewCategoriesSum(int count, String time) {
    return '$count 件 · $time';
  }

  @override
  String reviewCategoriesHours(int h) {
    return '$h 小时';
  }

  @override
  String reviewCategoriesMinutes(int m) {
    return '$m 分钟';
  }

  @override
  String reviewCategoriesHoursMinutes(int h, int m) {
    return '$h 小时 $m 分钟';
  }

  @override
  String get reviewCategoriesUnsorted => '还没归类';

  @override
  String reviewCategoriesSort(int count) {
    return 'AI 归类（还有 $count 件）';
  }

  @override
  String reviewCategoriesSorting(int count) {
    return '归类中，还剩 $count 件';
  }

  @override
  String reviewCategoriesCost(int points) {
    return '会把这些事和目标的标题发给 AI。这次大约扣 $points 点；归过的不再扣，新定了目标才会重对一遍。';
  }

  @override
  String get reviewCategoriesGuess => 'AI 猜的';

  @override
  String get reviewCategoriesYes => '对';

  @override
  String get reviewCategoriesNo => '不对';

  @override
  String get reviewCategoriesChange => '改分类';

  @override
  String get reviewCategoriesMajor => '大类';

  @override
  String get reviewCategoriesSub => '小类（可不填）';

  @override
  String reviewCategoriesSameName(int count) {
    return '同名的 $count 件会一起改。';
  }

  @override
  String get reviewCategoriesSameLater => '以后同名的事也照这个归。';

  @override
  String get reviewCategoriesWork => '工作';

  @override
  String get reviewCategoriesGrowth => '学习成长';

  @override
  String get reviewCategoriesHealth => '健康';

  @override
  String get reviewCategoriesMind => '心理';

  @override
  String get reviewCategoriesFamily => '家庭';

  @override
  String get reviewCategoriesSocial => '社交';

  @override
  String get reviewCategoriesFinance => '理财';

  @override
  String get reviewCategoriesChores => '生活事务';

  @override
  String get reviewCategoriesLeisure => '兴趣休闲';

  @override
  String get reviewCategoriesOther => '其他';

  @override
  String get reviewCategoriesNewMajor => '新大类';

  @override
  String get reviewCategoriesNameIt => '起个名字';

  @override
  String get glyphRule => '一个汉字，或一到两个字母';
}
