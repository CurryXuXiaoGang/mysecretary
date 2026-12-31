import 'package:intl/intl.dart';

String monthDayText(DateTime d, String locale) => DateFormat.MMMd(locale).format(d);
String yearText(DateTime d, String locale) => DateFormat.y(locale).format(d);
String yearMonthText(DateTime d, String locale) => DateFormat.yMMMM(locale).format(d);
String yearMonthDayText(DateTime d, String locale) => DateFormat.yMMMd(locale).format(d);

/// 服务端的时间带秒（09:00:00），给人看的写到分
String clockText(String time) => time.length > 5 ? time.substring(0, 5) : time;
String clockRangeText(String start, String? end) => [start, if (end != null) end].map(clockText).join(' - ');
