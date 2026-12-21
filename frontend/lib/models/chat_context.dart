// 聊天时附带的「用户此刻正在看什么」：日历页是选中的日期，任务详情页是任务编号。
// 只有这两个值，任务的标题、时间由服务端按用户自己查出来，不由客户端提供
class ChatContext {
  const ChatContext._(this.type, {this.date, this.taskId});

  const ChatContext.task(String taskId) : this._('task', taskId: taskId);

  factory ChatContext.calendar(DateTime day) => ChatContext._('calendar', date: _apiDate(day));

  final String type;
  final String? date;
  final String? taskId;

  Map<String, dynamic> toJson() => type == 'calendar' ? {'type': type, 'date': date} : {'type': type, 'taskId': taskId};

  @override
  bool operator ==(Object other) => other is ChatContext && other.type == type && other.date == date && other.taskId == taskId;

  @override
  int get hashCode => Object.hash(type, date, taskId);

  @override
  String toString() => 'ChatContext(${toJson()})';

  static String _apiDate(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}
