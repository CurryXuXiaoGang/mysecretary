import 'package:intl/intl.dart';

String monthDayText(DateTime d, String locale) => DateFormat.MMMd(locale).format(d);
String yearMonthText(DateTime d, String locale) => DateFormat.yMMMM(locale).format(d);
String yearMonthDayText(DateTime d, String locale) => DateFormat.yMMMd(locale).format(d);
