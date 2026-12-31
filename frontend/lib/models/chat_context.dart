// 聊天时附带的「用户此刻正在看什么」：日历页是选中的日期，任务详情页是任务编号，提问页是在问的那个插件，复盘页是正在看的月份。
// 发出去的只有这几个值，任务的标题、插件问的那句话由服务端自己查，不由客户端提供
class ChatContext {
  const ChatContext._(this.type, {this.date, this.month, this.taskId, this.pluginId, this.question});

  const ChatContext.task(String taskId) : this._('task', taskId: taskId);

  /// 回答插件到点问的那句；[question] 只用来在屏幕上补上那句，不发出去
  const ChatContext.plugin(String pluginId, {required String question})
      : this._('plugin', pluginId: pluginId, question: question);

  factory ChatContext.calendar(DateTime day) => ChatContext._('calendar', date: _apiDate(day));

  factory ChatContext.review(DateTime month) => ChatContext._('review', month: _apiDate(month).substring(0, 7));

  final String type;
  final String? date;
  final String? month;
  final String? taskId;
  final String? pluginId;
  final String? question;

  Map<String, dynamic> toJson() => {
        'type': type,
        if (date != null) 'date': date,
        if (month != null) 'month': month,
        if (taskId != null) 'taskId': taskId,
        if (pluginId != null) 'pluginId': pluginId,
      };

  @override
  bool operator ==(Object other) =>
      other is ChatContext &&
      other.type == type &&
      other.date == date &&
      other.month == month &&
      other.taskId == taskId &&
      other.pluginId == pluginId &&
      other.question == question;

  @override
  int get hashCode => Object.hash(type, date, month, taskId, pluginId, question);

  @override
  String toString() => 'ChatContext(${toJson()})';

  static String _apiDate(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}
