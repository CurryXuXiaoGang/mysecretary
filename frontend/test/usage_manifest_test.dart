import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/analytics/usage_events.dart';

/// 后端的事件清单是唯一的一份，App 这边多一个少一个都算错
final _manifest = jsonDecode(File('../backend/src/analytics/events.json').readAsStringSync()) as Map<String, dynamic>;

Map<String, dynamic> _asManifest(UsageField field) => {
      ...switch (field) {
        UsageChoice(:final values) => {'type': 'enum', 'values': values},
        UsageFlag() => {'type': 'bool'},
        UsageCount() => {'type': 'int'},
        UsagePage() => {'type': 'page'},
      },
      if (field.optional) 'optional': true,
    };

void main() {
  test('事件名、字段和取值与后端清单里 App 该记的一致', () {
    final expected = {
      for (final MapEntry(key: name, value: event) in (_manifest['events'] as Map<String, dynamic>).entries)
        if (event['by'] == 'client' && (event['platforms'] as List).contains('app')) name: event['fields'],
    };
    expect({
      for (final e in UsageEvent.values) e.wire: {for (final f in e.fields.entries) f.key: _asManifest(f.value)},
    }, expected);
  });

  test('页面模板与后端清单一致', () {
    expect(usagePages, unorderedEquals(_manifest['pages'] as List));
  });

  test('清单外的字段、取值和页面都丢掉，用户写的文字进不来', () {
    expect(UsageEvent.textCopied.clean({'what': '我的秘密', 'text': '我的秘密'}), isEmpty);
    expect(UsageEvent.screenView.clean({'screen': '/task/123', 'from': '/chat'}), {'from': '/chat'});
    expect(UsageEvent.appOpen.clean({'source': 'icon', 'cold': 'yes'}), {'source': 'icon'});
    expect(UsageEvent.appBackground.clean({'duration_s': -1}), isEmpty);
    expect(UsageEvent.appBackground.clean({'duration_s': 3}), {'duration_s': 3});
  });
}
