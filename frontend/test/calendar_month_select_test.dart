import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/providers/calendar_provider.dart';

void main() {
  late List<String> asked;
  CalendarNotifier build(DateTime now) => CalendarNotifier(
        now: () => now,
        fetchDayTasks: (day) async {
          asked.add(day);
          return [];
        },
        fetchMarks: (_) async => {},
      );
  setUp(() => asked = []);

  Future<String> flip(CalendarNotifier n, int year, int month, {DateTime? first, DateTime? last}) async {
    await n.selectSameDayIn(DateTime(year, month), first: first ?? DateTime(2000), last: last ?? DateTime(2100));
    // ignore: deprecated_member_use
    final d = n.debugState.selectedDate;
    return '${d.year}-${d.month}-${d.day}';
  }

  test('点了 31 号：2 月选最后一天，3 月回到 31，4 月 30', () async {
    final n = build(DateTime(2027, 1, 5));
    await n.selectDate(DateTime(2027, 1, 31));
    expect(await flip(n, 2027, 2), '2027-2-28');
    expect(asked.last, '2027-02-28');
    expect(await flip(n, 2027, 3), '2027-3-31');
    expect(await flip(n, 2027, 4), '2027-4-30');
    expect(await flip(n, 2027, 5), '2027-5-31');
  });

  test('闰年 2 月 29；跨年；往回翻；30 号', () async {
    final n = build(DateTime(2027, 12, 30));
    expect(await flip(n, 2028, 1), '2028-1-30');
    expect(await flip(n, 2028, 2), '2028-2-29');
    expect(await flip(n, 2028, 1), '2028-1-30');
    expect(await flip(n, 2027, 12), '2027-12-30');
  });

  test('在被缩到月底的那天上又点了一下：按新点的算', () async {
    final n = build(DateTime(2027, 1, 31));
    expect(await flip(n, 2027, 2), '2027-2-28');
    await n.selectDate(DateTime(2027, 2, 28));
    expect(await flip(n, 2027, 3), '2027-3-28');
  });

  test('超出月历能翻的范围：停在范围内', () async {
    final n = build(DateTime(2027, 1, 15));
    expect(await flip(n, 2026, 1, first: DateTime(2026, 1, 20, 13)), '2026-1-20');
    await n.selectDate(DateTime(2027, 1, 15));
    expect(await flip(n, 2028, 1, last: DateTime(2028, 1, 10, 9)), '2028-1-10');
    expect(await flip(n, 2027, 12), '2027-12-15');
  });
}
