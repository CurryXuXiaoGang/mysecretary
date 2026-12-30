import 'plugin_page.dart';

class ChatMessage {
  final String id;
  final String userId;
  final int role; // 1=user, 2=assistant
  final String content;
  final int inputType; // 1=文字, 2=语音转文字
  final bool isProactiveGreeting;
  final List<String>? relatedTaskIds;
  final bool countedInQuota;
  final DateTime createdAt;
  final List<PluginCardRecord>? pluginCards; // 助手消息上的插件卡片，来自服务端
  final bool isPluginDailyCard; // 客户端本地每日卡片，不写库

  const ChatMessage({
    required this.id,
    required this.userId,
    required this.role,
    required this.content,
    required this.inputType,
    required this.isProactiveGreeting,
    this.relatedTaskIds,
    required this.countedInQuota,
    required this.createdAt,
    this.pluginCards,
    this.isPluginDailyCard = false,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> json) => ChatMessage(
        id: json['id'] as String,
        userId: json['userId'] as String? ?? json['user_id'] as String? ?? '',
        role: json['role'] as int,
        content: json['content'] as String,
        inputType: json['inputType'] as int? ?? json['input_type'] as int? ?? 1,
        isProactiveGreeting: json['isProactiveGreeting'] as bool? ?? json['is_proactive_greeting'] as bool? ?? false,
        relatedTaskIds: (json['relatedTaskIds'] as List<dynamic>? ?? json['related_task_ids'] as List<dynamic>?)
            ?.map((e) => e.toString())
            .toList(),
        countedInQuota: json['countedInQuota'] as bool? ?? json['counted_in_quota'] as bool? ?? false,
        createdAt: (DateTime.tryParse(json['createdAt'] as String? ?? json['created_at'] as String? ?? '') ?? DateTime.now()).toLocal(),
        pluginCards: (json['pluginCards'] as List<dynamic>?)
            ?.map((e) => PluginCardRecord.fromJson(e as Map<String, dynamic>))
            .toList(),
        isPluginDailyCard: false, // 仅客户端本地，从服务端读取的消息不会有这个字段
      );

  static int _seq = 0;

  /// 只在本机的一条：刚说的话、刚收完的回复、问候、每日卡片。at 不给就是现在
  factory ChatMessage.local({
    required int role,
    DateTime? at,
    String content = '',
    int inputType = 1,
    bool greeting = false,
    PluginCardRecord? dailyCard,
  }) =>
      ChatMessage(
        id: '$_localPrefix${++_seq}',
        userId: '',
        role: role,
        content: content,
        inputType: inputType,
        isProactiveGreeting: greeting,
        isPluginDailyCard: dailyCard != null,
        pluginCards: dailyCard == null ? null : [dailyCard],
        countedInQuota: false,
        createdAt: at ?? DateTime.now(),
      );

  /// 秘书到点问的那句。没回之前由提问页画在最下面，回的时候先补进聊天里
  factory ChatMessage.asked(String question) => ChatMessage(
        id: '$_askedPrefix${++_seq}',
        userId: '',
        role: 2,
        content: question,
        inputType: 1,
        isProactiveGreeting: false,
        countedInQuota: false,
        createdAt: DateTime.now(),
      );

  static const _localPrefix = 'local_';
  static const _askedPrefix = '${_localPrefix}asked_';

  /// 只在本机，服务端还没有
  bool get isLocal => id.startsWith(_localPrefix);

  /// 是不是上面这样补进来的；回复完重新取的聊天记录里，这句是服务端存的，不算
  bool get isAsked => id.startsWith(_askedPrefix);

  bool get isUser => role == 1;
  bool get isAssistant => role == 2;

  // 用于 SSE 流式拼接时使用；保留所有字段包括 pluginCards
  ChatMessage copyWith({String? content}) => ChatMessage(
        id: id,
        userId: userId,
        role: role,
        content: content ?? this.content,
        inputType: inputType,
        isProactiveGreeting: isProactiveGreeting,
        relatedTaskIds: relatedTaskIds,
        countedInQuota: countedInQuota,
        createdAt: createdAt,
        pluginCards: pluginCards,
        isPluginDailyCard: isPluginDailyCard,
      );
}

// 用于 SSE 流式响应的临时消息（还未写库）
class StreamingMessage {
  final String content;
  final bool isDone;

  const StreamingMessage({required this.content, required this.isDone});
}
