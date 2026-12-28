import 'dart:async';
import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';

typedef QueuedEvent = ({String id, DateTime at, String json});

/// 一个账号在这台手机上还没发出去的使用记录：最多 1000 条、7 天，存在本机，断网和重开都不丢
class UsageQueue {
  UsageQueue(this._prefs, String account, this._now) : _key = '$_prefix$account' {
    _load();
  }

  static const _prefix = 'usage_queue_';
  static const _max = 1000;
  static const _maxAge = Duration(days: 7);

  final SharedPreferences _prefs;
  final DateTime Function() _now;
  final String _key;
  final _items = <QueuedEvent>[];
  bool _writing = false;
  bool _changed = false;

  /// 本机上有哪些账号的记录
  static Iterable<String> accounts(SharedPreferences prefs) =>
      prefs.getKeys().where((k) => k.startsWith(_prefix)).map((k) => k.substring(_prefix.length)).toList();

  int get length => _items.length;
  bool get isEmpty => _items.isEmpty;

  void add(QueuedEvent event) {
    _items.add(event);
    if (_items.length > _max) _items.removeRange(0, _items.length - _max);
    _save();
  }

  List<QueuedEvent> first(int count) => _items.take(count).toList();
  List<QueuedEvent> last(int count) => _items.sublist(_items.length > count ? _items.length - count : 0);

  void remove(List<QueuedEvent> events) {
    final ids = {for (final e in events) e.id};
    _items.removeWhere((e) => ids.contains(e.id));
    _save();
  }

  void clear() {
    if (_items.isEmpty && !_prefs.containsKey(_key)) return;
    _items.clear();
    _save();
  }

  /// 删掉放了超过 7 天的
  void prune() {
    final oldest = _now().subtract(_maxAge);
    final before = _items.length;
    _items.removeWhere((e) => e.at.isBefore(oldest));
    if (_items.length != before) _save();
  }

  void _load() {
    final List<String> stored;
    try {
      stored = _prefs.getStringList(_key) ?? const [];
    } catch (_) {
      _save(); // 存的不是一个列表：当没有
      return;
    }
    for (final json in stored) {
      try {
        final event = jsonDecode(json) as Map;
        _items.add((id: event['id'] as String, at: DateTime.parse(event['at'] as String), json: json));
      } catch (_) {} // 读不懂的不要了
    }
    if (_items.length != stored.length) _save();
    prune();
  }

  /// 同时只写一次；写的时候又变了，写完再写最新的，断网攒了很多条时也不会一条写一遍
  void _save() {
    if (_writing) {
      _changed = true;
      return;
    }
    _writing = true;
    unawaited(() async {
      try {
        do {
          _changed = false;
          if (_items.isEmpty) {
            await _prefs.remove(_key);
          } else {
            await _prefs.setStringList(_key, [for (final e in _items) e.json]);
          }
        } while (_changed);
      } catch (_) {
        // 存不进去：内存里还有，照样会发
      } finally {
        _writing = false;
      }
    }());
  }
}
