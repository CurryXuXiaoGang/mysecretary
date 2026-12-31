import 'dart:async';
import 'package:flutter/foundation.dart';
import '../analytics/usage.dart';
import 'audio_capture.dart';
import 'pcm_chunker.dart';
import 'transcript_assembler.dart';
import 'voice_connection.dart';
import 'voice_protocol.dart';
import 'voice_tokens.dart';

enum VoiceFailure { permission, busy, idle, unavailable }

enum VoicePhase { idle, recording, finishing }

// 松手后做什么：原地放进输入框、上滑发送、下滑改字
enum VoiceRelease { fill, send, edit }

@immutable
class VoiceInputState {
  const VoiceInputState({this.phase = VoicePhase.idle, this.text = '', this.seconds = 0, this.release = VoiceRelease.fill});

  final VoicePhase phase;
  final String text;
  final int seconds;
  // 录音中是手指当前所在的方向；整理中保留松手时的方向
  final VoiceRelease release;

  VoiceInputState copyWith({VoicePhase? phase, String? text, int? seconds, VoiceRelease? release}) => VoiceInputState(
        phase: phase ?? this.phase,
        text: text ?? this.text,
        seconds: seconds ?? this.seconds,
        release: release ?? this.release,
      );
}

sealed class VoiceOutcome {
  const VoiceOutcome();
}

class VoiceCommitted extends VoiceOutcome {
  const VoiceCommitted(this.text, {this.hitLimit = false, this.release = VoiceRelease.fill, this.complete = true});
  final String text;
  final bool hitLimit;
  final VoiceRelease release;
  // 收到了服务端的完整结果；超时或断线时用已收到的文字兜底则为 false
  final bool complete;
}

class VoiceEmpty extends VoiceOutcome {
  const VoiceEmpty();
}

class VoiceCancelled extends VoiceOutcome {
  const VoiceCancelled();
}

class VoiceFailed extends VoiceOutcome {
  const VoiceFailed(this.failure);
  final VoiceFailure failure;
}

// 一次「按住说话」的全过程。不依赖界面：按下 begin、抬起 end、取消 cancel；
// 过程中的文字通过 state 暴露，结束时通过 outcomes 发出恰好一个结果。
class VoiceInputController {
  VoiceInputController({
    required this.capture,
    required this.connector,
    required this.tokens,
    this.releaseWait = const Duration(seconds: 3),
    this.connectWait = const Duration(seconds: 10),
    this.maxDuration = const Duration(seconds: 60),
  });

  final AudioCapture capture;
  final VoiceConnector connector;
  final VoiceTokens tokens;
  final Duration releaseWait;
  final Duration connectWait;
  final Duration maxDuration;

  final ValueNotifier<VoiceInputState> state = ValueNotifier(const VoiceInputState());
  final StreamController<VoiceOutcome> _outcomes = StreamController<VoiceOutcome>.broadcast();
  Stream<VoiceOutcome> get outcomes => _outcomes.stream;

  // 每次录音一个编号；_finish 会让编号加 1，所有迟到的回调看到编号不对就直接丢弃
  int _generation = 0;
  bool _disposed = false;
  VoiceConnection? _connection;
  StreamSubscription<Uint8List>? _audioSub;
  StreamSubscription<VoiceServerMessage>? _messageSub;
  Timer? _tick;
  Timer? _maxTimer;
  Timer? _releaseTimer;
  TranscriptAssembler _assembler = TranscriptAssembler();
  PcmChunker _chunker = PcmChunker();
  final List<Uint8List> _buffered = [];
  bool _ready = false;
  bool _released = false;
  bool _stopSent = false;
  bool _hitLimit = false;

  Future<void> begin() async {
    if (_disposed || state.value.phase != VoicePhase.idle) return;
    final gen = ++_generation;
    state.value = const VoiceInputState(phase: VoicePhase.recording);
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (gen == _generation) state.value = state.value.copyWith(seconds: state.value.seconds + 1);
    });
    _maxTimer = Timer(maxDuration, () {
      if (gen == _generation) unawaited(_release(hitLimit: true));
    });

    try {
      final granted = await capture.ensurePermission();
      Usage.permission('microphone', granted);
      if (gen != _generation) return;
      if (!granted) {
        _finish(gen, const VoiceFailed(VoiceFailure.permission));
        return;
      }

      final Stream<Uint8List> audio;
      try {
        audio = await capture.start();
      } catch (_) {
        _finish(gen, const VoiceFailed(VoiceFailure.unavailable));
        return;
      }
      if (gen != _generation) {
        unawaited(_safeStop());
        return;
      }
      _audioSub = audio.listen((data) => _onAudio(gen, data));

      final connection = await _openConnection();
      if (gen != _generation) {
        unawaited(connection?.close());
        return;
      }
      if (connection == null) {
        _finish(gen, const VoiceFailed(VoiceFailure.unavailable));
        return;
      }
      _connection = connection;
      _messageSub = connection.messages.listen(
        (message) => _onMessage(gen, message),
        onDone: () => _onConnectionClosed(gen),
        onError: (_) => _onConnectionClosed(gen),
      );
      connection.sendStart();
    } catch (_) {
      if (gen == _generation) _finish(gen, const VoiceFailed(VoiceFailure.unavailable));
    }
  }

  Future<void> end() => _release(hitLimit: false);

  Future<void> cancel() async {
    if (state.value.phase == VoicePhase.idle) return;
    _connection?.sendCancel();
    _finish(_generation, const VoiceCancelled());
  }

  void setRelease(VoiceRelease release) {
    if (state.value.phase != VoicePhase.recording || state.value.release == release) return;
    state.value = state.value.copyWith(release: release);
  }

  void dispose() {
    if (_disposed) return;
    if (state.value.phase != VoicePhase.idle) {
      _connection?.sendCancel();
      _finish(_generation, const VoiceCancelled());
    }
    _disposed = true;
    _outcomes.close();
    state.dispose();
  }

  Future<void> _release({required bool hitLimit}) async {
    if (state.value.phase != VoicePhase.recording) return;
    // 还没开始采集就松手：按取消处理
    if (_audioSub == null) {
      await cancel();
      return;
    }
    final gen = _generation;
    _hitLimit = hitLimit;
    _tick?.cancel();
    _maxTimer?.cancel();
    // 到时长上限不是用户松的手，一律只放进输入框
    state.value = state.value.copyWith(phase: VoicePhase.finishing, release: hitLimit ? VoiceRelease.fill : null);
    await _audioSub?.cancel();
    _audioSub = null;
    await _safeStop();
    if (gen != _generation) return;
    final rest = _chunker.flush();
    if (rest != null) _sendOrBuffer(rest);
    _released = true;
    if (_ready) _sendStop();
    // 还没连上时多等一会儿：跨境网络或刚从后台回来，连接可能要好几秒，音频已经缓存着
    _releaseTimer = Timer(_ready ? releaseWait : connectWait, () => _commitCurrent(gen));
  }

  // 握手被服务端拒绝（令牌过期）时刷新一次令牌再连一次；网络不通不重试
  Future<VoiceConnection?> _openConnection() async {
    var token = await tokens.accessToken();
    for (var attempt = 0; attempt < 2; attempt++) {
      if (token == null) return null;
      try {
        return await connector.connect(token);
      } on VoiceHandshakeRejected {
        if (attempt == 1 || !await tokens.refresh()) return null;
        token = await tokens.accessToken();
      } on VoiceNetworkFailure {
        return null;
      }
    }
    return null;
  }

  void _onAudio(int gen, Uint8List data) {
    if (gen != _generation) return;
    for (final chunk in _chunker.add(data)) {
      _sendOrBuffer(chunk);
    }
  }

  void _sendOrBuffer(Uint8List chunk) {
    final connection = _connection;
    if (_ready && connection != null) {
      connection.sendAudio(chunk);
    } else {
      _buffered.add(chunk);
    }
  }

  void _sendStop() {
    if (_stopSent) return;
    _stopSent = true;
    _connection?.sendStop();
  }

  void _onMessage(int gen, VoiceServerMessage message) {
    if (gen != _generation) return;
    switch (message) {
      case VoiceReady():
        _ready = true;
        final connection = _connection;
        if (connection != null) {
          for (final chunk in _buffered) {
            connection.sendAudio(chunk);
          }
        }
        _buffered.clear();
        if (_released) {
          _sendStop();
          // 从连上这一刻起，重新给服务端 releaseWait 的时间出结果
          _releaseTimer?.cancel();
          _releaseTimer = Timer(releaseWait, () => _commitCurrent(gen));
        }
      case VoicePartial(:final segment, :final text):
        _assembler.onPartial(segment, text);
        state.value = state.value.copyWith(text: _assembler.text);
      case VoiceFinal(:final segment, :final text):
        _assembler.onFinal(segment, text);
        state.value = state.value.copyWith(text: _assembler.text);
      case VoiceDone(:final text, :final reason):
        _finish(
          gen,
          text.isEmpty ? const VoiceEmpty() : _committed(text, hitLimit: _hitLimit || reason == 'max_duration'),
        );
      case VoiceError(:final code):
        _finish(gen, VoiceFailed(_failureForError(code)));
    }
  }

  void _onConnectionClosed(int gen) {
    if (gen != _generation) return;
    if (state.value.phase == VoicePhase.finishing) {
      _commitCurrent(gen);
    } else {
      _finish(gen, const VoiceFailed(VoiceFailure.unavailable));
    }
  }

  void _commitCurrent(int gen) {
    if (gen != _generation || state.value.phase != VoicePhase.finishing) return;
    // 一直没连上，不能说成「没听清」
    if (!_ready) {
      _finish(gen, const VoiceFailed(VoiceFailure.unavailable));
      return;
    }
    final text = _assembler.text;
    _finish(gen, text.isEmpty ? const VoiceEmpty() : _committed(text, hitLimit: _hitLimit, complete: false));
  }

  // 只有用户松手后（finishing）且没到时长上限，方向才算数
  VoiceCommitted _committed(String text, {required bool hitLimit, bool complete = true}) => VoiceCommitted(
        text,
        hitLimit: hitLimit,
        release: state.value.phase == VoicePhase.finishing && !hitLimit ? state.value.release : VoiceRelease.fill,
        complete: complete,
      );

  VoiceFailure _failureForError(String code) => switch (code) {
        'busy' => VoiceFailure.busy,
        'idle_timeout' => VoiceFailure.idle,
        _ => VoiceFailure.unavailable,
      };

  Future<void> _safeStop() async {
    try {
      await capture.stop();
    } catch (_) {
      // 没有在录音时停止会失败，不影响收尾
    }
  }

  void _finish(int gen, VoiceOutcome outcome) {
    if (gen != _generation) return;
    _generation++;
    _tick?.cancel();
    _maxTimer?.cancel();
    _releaseTimer?.cancel();
    unawaited(_audioSub?.cancel());
    _audioSub = null;
    unawaited(_safeStop());
    unawaited(_messageSub?.cancel());
    _messageSub = null;
    final connection = _connection;
    _connection = null;
    if (connection != null) unawaited(connection.close());
    _buffered.clear();
    _assembler = TranscriptAssembler();
    _chunker = PcmChunker();
    _ready = false;
    _released = false;
    _stopSent = false;
    _hitLimit = false;
    state.value = const VoiceInputState();
    if (!_outcomes.isClosed) _outcomes.add(outcome);
  }
}
