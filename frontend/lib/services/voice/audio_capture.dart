import 'dart:typed_data';
import 'package:record/record.dart';

abstract class AudioCapture {
  // 已授权返回 true；没授权时会弹系统权限框
  Future<bool> ensurePermission();
  // 16kHz、单声道、16 位小端 PCM
  Future<Stream<Uint8List>> start();
  Future<void> stop();
  Future<void> dispose();
}

class RecordAudioCapture implements AudioCapture {
  // 第一次按住说话时才创建：构造 AudioRecorder 会走原生通道，页面一打开就创建没有必要，测试里也没有这个插件
  AudioRecorder? _created;
  AudioRecorder get _recorder => _created ??= AudioRecorder();

  @override
  Future<bool> ensurePermission() => _recorder.hasPermission();

  @override
  Future<Stream<Uint8List>> start() => _recorder.startStream(
        const RecordConfig(encoder: AudioEncoder.pcm16bits, sampleRate: 16000, numChannels: 1),
      );

  @override
  Future<void> stop() async {
    await _created?.stop();
  }

  @override
  Future<void> dispose() async {
    await _created?.dispose();
    _created = null;
  }
}
