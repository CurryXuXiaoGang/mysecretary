import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../l10n/app_language.dart';
import '../task_reminder/reminder_rules.dart';
import 'usage_events.dart';
import 'usage_queue.dart';

/// 发一批，返回 HTTP 状态码；网络不通时抛异常
typedef UsageSender = Future<int?> Function(String body, String token);

/// 使用统计：把界面动作记成事件，存在本机再成批发。只在发布版创建（见 usage.dart）。
/// 自身的任何异常都吞掉，不影响界面和业务
class UsageTracker with WidgetsBindingObserver {
  UsageTracker({
    required this.platform,
    required SharedPreferences prefs,
    required Future<String?> Function() readToken,
    required UsageSender send,
    required Future<String> Function() readVersion,
    DateTime Function()? now,
  })  : _prefs = prefs,
        _readToken = readToken,
        _post = send,
        _readVersion = readVersion,
        _now = now ?? DateTime.now {
    _shownAt = _now();
  }

  static const _sendAt = 20;
  static const _batch = 100;
  static const _interval = Duration(seconds: 30);
  static const _sessionGap = Duration(minutes: 30);
  static const _permissionPrefix = 'usage_permissions_';

  // 登录之前发生、登录之后仍然有用的几种，先留在内存里；别的没登录时不记
  static const _keepUntilLogin = {UsageEvent.appOpen, UsageEvent.reminderOpened, UsageEvent.appError};
  static const _maxHeld = 20;

  final String platform;
  final SharedPreferences _prefs;
  final Future<String?> Function() _readToken;
  final UsageSender _post;
  final Future<String> Function() _readVersion;
  final DateTime Function() _now;
  String? _version;

  String _session = _newId();
  int _seq = 0;

  String? _account;
  bool _on = true;
  UsageQueue? _queue;
  final _queues = <String, UsageQueue>{};
  final _held = <_Event>[];

  String? _page;
  late DateTime _shownAt; // 这次来到前台的时刻
  DateTime? _leftAt; // 离开前台的时刻；在前台时是 null
  String? _tapped; // 还没回到前台就点了哪种提醒
  _Event? _opening; // 刚回到前台、还不知道是不是点提醒来的
  bool _newVisit = false; // 这次回来算新会话，要补一条正在看的页面
  Timer? _openingTimer;

  Timer? _timer;
  bool _sending = false;
  bool _failed = false; // 上次没发成：等定时器，不要每记一条就试一次

  Map<String, String> get headers => {
        'X-Session-Id': _session,
        'X-Client-Platform': platform,
        if (_version case final version?) 'X-App-Version': version,
      };

  void start() {
    WidgetsBinding.instance.addObserver(this);
    unawaited(() async {
      try {
        _version = await _readVersion();
      } catch (_) {}
    }());
    _quietly(() {
      // 建队列时就会删掉过期的；别的账号留下的也要删
      for (final account in UsageQueue.accounts(_prefs)) {
        _queueOf(account);
      }
    });
  }

  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _openingTimer?.cancel();
  }

  // ─── 账号 ───

  /// 现在登录的是谁；没登录是 null。[on] 为假时（关掉了开关、测试账户）什么都不记，没发的也清掉
  void setAccount(String? id, {bool on = true}) => _quietly(() {
        if (id != _account) {
          _settle();
          if (_account != null) _startSession(); // 会话编号不能把两个账号连起来
          _account = id;
          _queue = id == null ? null : _queueOf(id);
        }
        _on = on;
        if (id == null) return;
        if (!on) {
          _held.clear();
          _erase(id);
          return;
        }
        final held = [..._held];
        _held.clear();
        held.forEach(_add);
      });

  /// 用户点了退出登录、令牌还没清：用现在的令牌把剩下的连同「退出」发掉，不等结果
  Future<void> signingOut() async {
    record(UsageEvent.signedOut);
    try {
      final queue = _queue;
      if (queue == null || queue.isEmpty) return;
      final token = await _readToken();
      if (token == null) return;
      final body = _body(queue.last(_batch));
      unawaited(() async {
        try {
          await _post(body, token);
        } catch (_) {}
      }());
    } catch (_) {}
  }

  /// 退出登录、注销、续期被拒以后，本机不再留任何账号的记录：
  /// 在测试账户里退出时，当前账号不是本人账户，只清当前的会漏掉本人没发出的
  void forgetAll() => _quietly(() {
        for (final account in {..._queues.keys, ...UsageQueue.accounts(_prefs)}) {
          _erase(account);
        }
        // 没有排队记录的账号也可能留着权限结果
        for (final key in _prefs.getKeys().where((k) => k.startsWith(_permissionPrefix)).toList()) {
          _erase(key.substring(_permissionPrefix.length));
        }
      });

  void _erase(String account) {
    _queueOf(account).clear();
    if (_prefs.containsKey('$_permissionPrefix$account')) {
      unawaited(_prefs.remove('$_permissionPrefix$account').then((_) {}, onError: (_) {}));
    }
  }

  UsageQueue _queueOf(String account) => _queues[account] ??= UsageQueue(_prefs, account, _now);

  // ─── 记 ───

  void record(UsageEvent event, [Map<String, Object?> props = const {}]) => _quietly(() {
        _settle();
        _record(event, props);
      });

  void _record(UsageEvent event, Map<String, Object?> props) {
    if (_account == null ? !_keepUntilLogin.contains(event) : !_on) return;
    _add(_make(event, props));
  }

  _Event _make(UsageEvent event, Map<String, Object?> props) =>
      _Event(event, _now().toUtc(), _session, _seq++, event.clean(props));

  void _add(_Event event) {
    final queue = _queue;
    if (queue == null) {
      final again = event.event == UsageEvent.appOpen && _held.any((e) => e.event == UsageEvent.appOpen);
      if (_keepUntilLogin.contains(event.event) && !again && _held.length < _maxHeld) _held.add(event);
      return;
    }
    if (!_on) return;
    queue.add(event.queued);
    if (queue.length >= _sendAt && !_failed) {
      unawaited(send());
    } else {
      _schedule();
    }
  }

  /// 换到了哪一页（路由模板）。不在清单里的不记
  void pageChanged(String template) => _quietly(() {
        if (template == '/' || template == _page || !usagePages.contains(template)) return;
        final from = _page;
        _settle(); // 先补上一页，再记新的
        _page = template;
        _record(UsageEvent.screenView, {'screen': template, 'from': from});
      });

  /// 系统权限的结果。勾过一次以后每次用都会再查到同样的结果，所以变了才记
  void permission(String name, bool granted) => _quietly(() {
        final account = _account;
        if (account == null || !_on) return;
        final key = '$_permissionPrefix$account';
        final known = _prefs.getStringList(key) ?? const <String>[];
        if (known.contains('$name:$granted')) return;
        unawaited(_prefs.setStringList(key, [
          ...known.where((e) => !e.startsWith('$name:')),
          '$name:$granted',
        ]).then((_) {}, onError: (_) {}));
        record(UsageEvent.permissionResult, {'permission': name, 'granted': granted});
      });

  // ─── 打开、离开 ───

  /// 刚启动；[payload] 是点开 App 的那条通知带的内容
  void opened({String? payload}) => _quietly(() {
        final kind = payload == null ? null : _kindOf(payload);
        _record(UsageEvent.appOpen, {'source': _sourceOf(kind), 'cold': true});
        if (kind != null) _record(UsageEvent.reminderOpened, {'kind': kind});
      });

  /// App 已经在运行时点了一条提醒。可能比「回到前台」早到，也可能晚到
  void reminderTapped(String payload) => _quietly(() {
        final kind = _kindOf(payload);
        if (_leftAt != null) {
          _tapped = kind;
          return;
        }
        _opening?.props['source'] = _sourceOf(kind);
        record(UsageEvent.reminderOpened, {'kind': kind});
      });

  String _kindOf(String payload) => pluginIdOf(payload) == null ? 'task' : 'plugin';
  String _sourceOf(String? kind) => kind == null ? 'icon' : '${kind}_reminder';

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) _quietly(_left);
    if (state == AppLifecycleState.resumed) _quietly(_returned);
  }

  void _left() {
    if (_leftAt != null) return;
    final now = _now();
    record(UsageEvent.appBackground, {'duration_s': max(0, now.difference(_shownAt).inSeconds)});
    _leftAt = now;
    unawaited(send());
  }

  void _returned() {
    final left = _leftAt;
    if (left == null) return; // 只是下拉通知栏、弹了系统窗口，没有离开过
    _leftAt = null;
    _shownAt = _now();
    if (_shownAt.difference(left) > _sessionGap) {
      _startSession();
      _newVisit = true;
      _queue?.prune();
    }
    final kind = _tapped;
    _tapped = null;
    if (_account != null && !_on) return;
    _opening = _make(UsageEvent.appOpen, {'source': _sourceOf(kind), 'cold': false});
    if (kind != null) {
      record(UsageEvent.reminderOpened, {'kind': kind});
    } else {
      _openingTimer = Timer(const Duration(seconds: 1), () => _quietly(_settle));
    }
  }

  /// 「打开」要排在后面所有动作的前面：有了下一个动作，或者过了一秒，来源就定了
  void _settle() {
    final opening = _opening;
    if (opening == null) return;
    _opening = null;
    _openingTimer?.cancel();
    _add(opening);
    if (_newVisit) _record(UsageEvent.screenView, {'screen': _page});
    _newVisit = false;
  }

  void _startSession() {
    _session = _newId();
    _seq = 0;
    _held.clear();
  }

  // ─── 发 ───

  void _schedule() => _timer ??= Timer(_interval, () {
        _timer = null;
        unawaited(send());
      });

  Future<void> send() async {
    final queue = _queue;
    if (_sending || queue == null || queue.isEmpty) return;
    _sending = true;
    _timer?.cancel();
    _timer = null;
    var delivered = false;
    try {
      do {
        delivered = false;
        final token = await _readToken();
        // 读令牌的时候退出或换了账号：不能用别人的登录状态发
        if (token == null || !identical(queue, _queue) || queue.isEmpty) break;
        final events = queue.first(_batch);
        final status = await _post(_body(events), token);
        // 收下了或明确拒绝才删；其余留着再发
        if (status != 204 && status != 400) break;
        queue.remove(events);
        delivered = true;
      } while (queue.length >= _sendAt && identical(queue, _queue));
    } catch (_) {
      // 断网：留在队列里
    }
    _sending = false;
    _failed = !delivered;
    if (!(_queue?.isEmpty ?? true)) _schedule();
  }

  String _body(List<QueuedEvent> events) {
    final info = jsonEncode({
      'platform': platform,
      if (_version case final version?) 'appVersion': version,
      'language': AppLanguage.current,
    });
    return '${info.substring(0, info.length - 1)},"events":[${events.map((e) => e.json).join(',')}]}';
  }

  void _quietly(void Function() action) {
    try {
      action();
    } catch (_) {
      // 记不成就不记
    }
  }
}

class _Event {
  _Event(this.event, this.at, this.session, this.seq, this.props);

  final UsageEvent event;
  final DateTime at;
  final String session;
  final int seq;
  final Map<String, Object> props;

  QueuedEvent get queued {
    final id = _newId();
    return (
      id: id,
      at: at,
      json: jsonEncode({
        'id': id,
        'name': event.wire,
        'at': at.toIso8601String(),
        'session': session,
        'seq': seq,
        'props': props,
      }),
    );
  }
}

final _random = Random.secure();

/// 随机的 UUID（第 4 版）
String _newId() {
  final bytes = List.generate(16, (_) => _random.nextInt(256));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  final hex = [for (final b in bytes) b.toRadixString(16).padLeft(2, '0')].join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}
