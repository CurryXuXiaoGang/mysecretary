class AppUser {
  final String id;
  final String? nickname;
  final String assistantName;
  final String? avatarUrl;
  // 账号上记录的预置头像编号，没选过为 null
  final String? assistantAvatar;
  final String? userAvatar;
  // 资料里到底有没有这两个字段：旧后端没有，这时的 null 不代表没选过
  final bool hasAvatarFields;
  final String timezone;
  final String language;
  // 账号语言的修改次数；0 表示账号没选过或暂时用不了账号语言
  final int languageRev;
  // 这份资料是从哪份响应解析出来的：copyWith 沿用，用来认出资料有没有真的更新
  final Object? fetched;
  final bool voiceReplyEnabled;
  final String nightSummaryTime;
  final String morningGreetingTime;
  final String sleepStartTime;
  final String sleepEndTime;
  final String workStartTime;
  final String workEndTime;
  // 测试账户标记，来自 GET /users/me 和登录响应
  final bool isTestAccount;
  final bool canUseTestAccount;
  // 还没做过基础设置：进来先走引导页
  final bool needsOnboarding;
  // 「使用数据统计」开关，跟账号走
  final bool usageStats;

  const AppUser({
    required this.id,
    this.nickname,
    this.assistantName = '',
    this.avatarUrl,
    this.assistantAvatar,
    this.userAvatar,
    this.hasAvatarFields = true,
    required this.timezone,
    this.language = 'zh',
    this.languageRev = 0,
    this.fetched,
    required this.voiceReplyEnabled,
    required this.nightSummaryTime,
    required this.morningGreetingTime,
    required this.sleepStartTime,
    required this.sleepEndTime,
    required this.workStartTime,
    required this.workEndTime,
    this.isTestAccount = false,
    this.canUseTestAccount = false,
    this.needsOnboarding = false,
    this.usageStats = true,
  });

  factory AppUser.fromJson(Map<String, dynamic> json) => AppUser(
        id: json['id'] as String,
        nickname: json['nickname'] as String?,
        assistantName: json['assistantName'] as String? ?? '',
        avatarUrl: json['avatarUrl'] as String?,
        assistantAvatar: json['assistantAvatar'] as String?,
        userAvatar: json['userAvatar'] as String?,
        hasAvatarFields: json.containsKey('assistantAvatar') || json.containsKey('userAvatar'),
        timezone: json['timezone'] as String? ?? 'Asia/Shanghai',
        language: json['language'] as String? ?? 'zh',
        languageRev: json['languageRev'] as int? ?? 0,
        fetched: json,
        voiceReplyEnabled: json['voiceReplyEnabled'] as bool? ?? true,
        nightSummaryTime: json['nightSummaryTime'] as String? ?? '21:00:00',
        morningGreetingTime: json['morningGreetingTime'] as String? ?? '07:00:00',
        sleepStartTime: json['sleepStartTime'] as String? ?? '23:00',
        sleepEndTime: json['sleepEndTime'] as String? ?? '07:00',
        workStartTime: json['workStartTime'] as String? ?? '09:00',
        workEndTime: json['workEndTime'] as String? ?? '18:00',
        isTestAccount: json['isTestAccount'] as bool? ?? false,
        canUseTestAccount: json['canUseTestAccount'] as bool? ?? false,
        needsOnboarding: json['needsOnboarding'] as bool? ?? false,
        usageStats: json['usageStats'] as bool? ?? true,
      );

  AppUser copyWith({
    String? nickname,
    String? assistantName,
    String? timezone,
    String? language,
    bool? voiceReplyEnabled,
    String? nightSummaryTime,
    String? morningGreetingTime,
    String? sleepStartTime,
    String? sleepEndTime,
    String? workStartTime,
    String? workEndTime,
    String? assistantAvatar,
    String? userAvatar,
    bool? needsOnboarding,
    Object? fetched,
  }) =>
      AppUser(
        id: id,
        nickname: nickname ?? this.nickname,
        assistantName: assistantName ?? this.assistantName,
        avatarUrl: avatarUrl,
        assistantAvatar: assistantAvatar ?? this.assistantAvatar,
        userAvatar: userAvatar ?? this.userAvatar,
        hasAvatarFields: hasAvatarFields,
        timezone: timezone ?? this.timezone,
        language: language ?? this.language,
        languageRev: languageRev,
        fetched: fetched ?? this.fetched,
        voiceReplyEnabled: voiceReplyEnabled ?? this.voiceReplyEnabled,
        nightSummaryTime: nightSummaryTime ?? this.nightSummaryTime,
        morningGreetingTime: morningGreetingTime ?? this.morningGreetingTime,
        sleepStartTime: sleepStartTime ?? this.sleepStartTime,
        sleepEndTime: sleepEndTime ?? this.sleepEndTime,
        workStartTime: workStartTime ?? this.workStartTime,
        workEndTime: workEndTime ?? this.workEndTime,
        isTestAccount: isTestAccount,
        canUseTestAccount: canUseTestAccount,
        needsOnboarding: needsOnboarding ?? this.needsOnboarding,
        usageStats: usageStats,
      );
}
