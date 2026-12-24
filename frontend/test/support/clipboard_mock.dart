import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

// 模拟系统剪贴板：记下最后一次写入的文字，其余平台调用（如触觉反馈）一律忽略
class ClipboardMock {
  String? text;
}

ClipboardMock mockClipboard() {
  final mock = ClipboardMock();
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    switch (call.method) {
      case 'Clipboard.setData':
        mock.text = (call.arguments as Map)['text'] as String?;
        return null;
      case 'Clipboard.getData':
        return <String, Object?>{'text': mock.text};
      default:
        return null;
    }
  });
  addTearDown(() => messenger.setMockMethodCallHandler(SystemChannels.platform, null));
  return mock;
}
