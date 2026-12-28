import 'package:flutter/services.dart';

const _channel = MethodChannel('com.example.mysecretary/speech');

/// 手机所在的时区名，比如 Asia/Shanghai；拿不到时按中国时间
Future<String> deviceTimezone() async {
  try {
    return await _channel.invokeMethod<String>('getTimezone') ?? 'Asia/Shanghai';
  } catch (_) {
    return 'Asia/Shanghai';
  }
}
