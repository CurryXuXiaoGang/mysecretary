import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/analytics/usage.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';
import 'package:mysecretary/services/analytics/usage_tracker.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 真的那套统计，只有网络是假的；看记了哪些事件
class UsageProbe {
  UsageProbe._(this._prefs, this.tracker, this._sent);

  final SharedPreferences _prefs;
  final UsageTracker tracker;
  final List<Map<String, dynamic>> _sent;

  static Future<UsageProbe> install({String? account = '1'}) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final sent = <Map<String, dynamic>>[];
    final tracker = UsageTracker(
      platform: 'android',
      prefs: prefs,
      readToken: () async => 'token',
      send: (body, _) async {
        sent.addAll(((jsonDecode(body) as Map)['events'] as List).cast<Map<String, dynamic>>());
        return 204;
      },
      readVersion: () async => '1.0.0+1',
    )..start();
    if (account != null) tracker.setAccount(account);
    Usage.tracker = tracker;
    addTearDown(() => Usage.tracker = null);
    return UsageProbe._(prefs, tracker, sent);
  }

  List<Map<String, dynamic>> get _all => [
        ..._sent,
        for (final json in _prefs.getStringList('usage_queue_1') ?? <String>[]) jsonDecode(json) as Map<String, dynamic>,
      ];

  /// 记下的这种事件的字段，按先后
  List<Object?> of(UsageEvent event) => [for (final e in _all) if (e['name'] == event.wire) e['props']];

  void dispose() {
    tracker.dispose();
    Usage.tracker = null;
  }
}
