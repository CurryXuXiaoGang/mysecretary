import 'dart:io' show Platform;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_tts/flutter_tts.dart';

// 朗读助手回复的出口。测试里换成假的，不去碰 flutter_tts 的原生通道
abstract class SpeechOutput {
  // 设置语言、语速，并让 speak 等到读完再返回；iOS 上还要配置音频会话
  Future<void> prepare(String languageTag);
  Future<void> speak(String text, String languageTag);
  Future<void> stop();
  // 录音会改动 iOS 的音频会话，每次录音结束后重设一次，朗读才能继续正常发声；其他平台什么也不做
  Future<void> reconfigureAudioSession();
}

class FlutterTtsOutput implements SpeechOutput {
  // 第一次用到才创建：构造 FlutterTts 会走原生通道，页面一打开就创建没有必要，测试里也没有这个插件
  FlutterTts? _created;
  FlutterTts get _tts => _created ??= FlutterTts();
  bool _prepared = false;

  @override
  Future<void> prepare(String languageTag) async {
    await _tts.setLanguage(languageTag);
    await _tts.setSpeechRate(0.55);
    await _tts.awaitSpeakCompletion(true);
    await reconfigureAudioSession();
    _prepared = true;
  }

  @override
  Future<void> speak(String text, String languageTag) async {
    if (!_prepared) await prepare(languageTag);
    await _tts.setLanguage(languageTag);
    await _tts.speak(text);
  }

  @override
  Future<void> stop() async {
    await _created?.stop();
  }

  @override
  Future<void> reconfigureAudioSession() async {
    if (!Platform.isIOS) return;
    await _tts.setSharedInstance(true);
    await _tts.setIosAudioCategory(
      IosTextToSpeechAudioCategory.playback,
      [
        IosTextToSpeechAudioCategoryOptions.allowBluetooth,
        IosTextToSpeechAudioCategoryOptions.allowBluetoothA2DP,
        IosTextToSpeechAudioCategoryOptions.mixWithOthers,
        IosTextToSpeechAudioCategoryOptions.defaultToSpeaker,
      ],
      IosTextToSpeechAudioMode.defaultMode,
    );
  }
}

final speechOutputProvider = Provider<SpeechOutput>((ref) => FlutterTtsOutput());
