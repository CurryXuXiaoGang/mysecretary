/// 秘书给某个月写的建议
class ReviewAdvice {
  const ReviewAdvice({required this.text, required this.writtenAt, required this.outdated});

  /// 几行纯文字，一行一条
  final String text;

  /// 什么时候写好的，用来认出是不是比手上的新
  final DateTime writtenAt;

  /// 写完以后这个月的数字变了
  final bool outdated;

  factory ReviewAdvice.fromJson(Map<String, dynamic> json) => ReviewAdvice(
        text: json['text'] as String,
        writtenAt: DateTime.parse(json['writtenAt'] as String),
        outdated: json['outdated'] as bool,
      );
}
