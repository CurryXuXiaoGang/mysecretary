import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/audio_capture.dart';
import 'package:mysecretary/services/voice/voice_connection.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:record/record.dart';
import 'support/voice_fakes.dart';

class Harness {
  Harness({
    Duration releaseWait = const Duration(milliseconds: 200),
    Duration connectWait = const Duration(seconds: 10),
    Duration maxDuration = const Duration(seconds: 60),
  }) {
    controller = VoiceInputController(
      capture: capture,
      connector: connector,
      tokens: tokens,
      releaseWait: releaseWait,
      connectWait: connectWait,
      maxDuration: maxDuration,
    );
    addTearDown(controller.dispose);
  }

  final capture = FakeCapture();
  final connector = FakeConnector();
  final tokens = FakeTokens();
  late final VoiceInputController controller;

  FakeConnection get conn => connector.connections.single;
  Future<VoiceOutcome> get nextOutcome => controller.outcomes.first;
}

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 20));

void main() {
  test('正常一次：音频先缓存，ready 后补发；说话时文字实时更新；松开后发 stop，收到 done 提交全文', () async {
    final h = Harness();
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect(h.capture.started, isTrue);
    expect(h.conn.sent, ['start']);
    expect(h.controller.state.value.phase, VoicePhase.recording);

    h.capture.push(3200);
    h.capture.push(3200);
    await settle();
    expect(h.conn.audio, isEmpty);

    h.conn.serverSends(const VoiceReady());
    await settle();
    expect(h.conn.audio, hasLength(2));

    h.conn.serverSends(const VoicePartial(0, '明天'));
    await settle();
    expect(h.controller.state.value.text, '明天');
    h.conn.serverSends(const VoiceFinal(0, '明天开会。'));
    h.conn.serverSends(const VoicePartial(1, '带'));
    await settle();
    expect(h.controller.state.value.text, '明天开会。带');

    await h.controller.end();
    expect(h.controller.state.value.phase, VoicePhase.finishing);
    expect(h.conn.sent, ['start', 'stop']);
    expect(h.capture.stopCount, greaterThan(0));

    h.conn.serverSends(const VoiceDone('明天开会。带电脑。', 'stop'));
    final result = await outcome;
    expect(result, isA<VoiceCommitted>());
    expect((result as VoiceCommitted).text, '明天开会。带电脑。');
    expect(result.hitLimit, isFalse);
    expect(result.release, VoiceRelease.fill);
    expect(result.complete, isTrue);
    expect(h.controller.state.value.phase, VoicePhase.idle);
    expect(h.conn.closed, isTrue);
  });

  test('权限被拒绝：结果携带 permission failure，不开始采集也不连接', () async {
    final h = Harness();
    h.capture.permission = false;
    final outcome = h.nextOutcome;
    await h.controller.begin();
    final result = await outcome as VoiceFailed;
    expect(result.failure, VoiceFailure.permission);
    expect(h.capture.started, isFalse);
    expect(h.connector.tokensUsed, isEmpty);
    expect(h.controller.state.value.phase, VoicePhase.idle);
  });

  test('握手被 401 拒绝：刷新令牌后用新令牌重连一次，成功后正常继续', () async {
    final h = Harness();
    h.connector.failures.add(const VoiceHandshakeRejected());
    await h.controller.begin();
    expect(h.connector.tokensUsed, ['tok-1', 'tok-2']);
    expect(h.tokens.refreshCount, 1);
    expect(h.conn.sent, ['start']);
  });

  test('握手被拒两次：只重试一次，然后结果携带 unavailable failure', () async {
    final h = Harness();
    h.connector.failures.addAll([const VoiceHandshakeRejected(), const VoiceHandshakeRejected()]);
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).failure, VoiceFailure.unavailable);
    expect(h.tokens.refreshCount, 1);
  });

  test('握手被拒但刷新令牌也失败：结果携带 unavailable failure，不重连', () async {
    final h = Harness();
    h.tokens.refreshOk = false;
    h.connector.failures.add(const VoiceHandshakeRejected());
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).failure, VoiceFailure.unavailable);
    expect(h.connector.tokensUsed, ['tok-1']);
  });

  test('网络不通：结果携带 unavailable failure，不刷新令牌', () async {
    final h = Harness();
    h.connector.failures.add(const VoiceNetworkFailure());
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).failure, VoiceFailure.unavailable);
    expect(h.tokens.refreshCount, 0);
  });

  test('服务端错误码映射到正确的 VoiceFailure', () async {
    for (final entry in {
      'busy': VoiceFailure.busy,
      'idle_timeout': VoiceFailure.idle,
      'unavailable': VoiceFailure.unavailable,
    }.entries) {
      final h = Harness();
      await h.controller.begin();
      final outcome = h.nextOutcome;
      h.conn.serverSends(VoiceError(entry.key));
      expect((await outcome as VoiceFailed).failure, entry.value, reason: entry.key);
      expect(h.controller.state.value.phase, VoicePhase.idle);
    }
  });

  for (final release in [VoiceRelease.send, VoiceRelease.edit]) {
    test('停在 ${release.name} 松手：整理中保留方向，done 带出它且结果完整', () async {
      final h = Harness();
      await h.controller.begin();
      h.conn.serverSends(const VoiceReady());
      await settle();
      final outcome = h.nextOutcome;
      h.controller.setRelease(release);
      expect(h.controller.state.value.release, release);
      await h.controller.end();
      expect(h.controller.state.value.release, release);
      h.controller.setRelease(VoiceRelease.fill); // 整理中不能再改
      expect(h.controller.state.value.release, release);
      h.conn.serverSends(const VoiceDone('明天开会。', 'stop'));
      final result = await outcome as VoiceCommitted;
      expect(result.release, release);
      expect(result.complete, isTrue);
      expect(h.controller.state.value.release, VoiceRelease.fill);
    });

    test('${release.name}：超时兜底的结果标记为不完整', () async {
      final h = Harness(releaseWait: const Duration(milliseconds: 60));
      await h.controller.begin();
      h.conn.serverSends(const VoiceReady());
      h.conn.serverSends(const VoicePartial(0, '明天下午'));
      await settle();
      final outcome = h.nextOutcome;
      h.controller.setRelease(release);
      await h.controller.end();
      final result = await outcome as VoiceCommitted;
      expect(result.release, release);
      expect(result.complete, isFalse);
    });

    test('${release.name}：整理中连接断开，兜底结果标记为不完整', () async {
      final h = Harness();
      await h.controller.begin();
      h.conn.serverSends(const VoiceReady());
      h.conn.serverSends(const VoicePartial(0, '明天下午'));
      await settle();
      final outcome = h.nextOutcome;
      h.controller.setRelease(release);
      await h.controller.end();
      h.conn.serverCloses();
      final result = await outcome as VoiceCommitted;
      expect(result.release, release);
      expect(result.complete, isFalse);
    });
  }

  test('滑回原地后松手：按 fill 处理', () async {
    final h = Harness();
    await h.controller.begin();
    h.controller.setRelease(VoiceRelease.send);
    h.controller.setRelease(VoiceRelease.fill);
    final outcome = h.nextOutcome;
    await h.controller.end();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoiceDone('好。', 'stop'));
    expect((await outcome as VoiceCommitted).release, VoiceRelease.fill);
  });

  test('停在发送状态到 60 秒上限：fill', () async {
    final h = Harness(maxDuration: const Duration(milliseconds: 80));
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    h.controller.setRelease(VoiceRelease.send);
    await Future<void>.delayed(const Duration(milliseconds: 160));
    expect(h.controller.state.value.phase, VoicePhase.finishing);
    expect(h.controller.state.value.release, VoiceRelease.fill);
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('说了很久。', 'stop'));
    final result = await outcome as VoiceCommitted;
    expect(result.release, VoiceRelease.fill);
    expect(result.hitLimit, isTrue);
  });

  test('停在发送状态、服务端按 max_duration 结束：fill', () async {
    final h = Harness();
    await h.controller.begin();
    h.controller.setRelease(VoiceRelease.send);
    await h.controller.end();
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('一大段。', 'max_duration'));
    final result = await outcome as VoiceCommitted;
    expect(result.release, VoiceRelease.fill);
    expect(result.hitLimit, isTrue);
  });

  test('还没松手服务端就 done：fill', () async {
    final h = Harness();
    await h.controller.begin();
    h.controller.setRelease(VoiceRelease.send);
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('好。', 'stop'));
    expect((await outcome as VoiceCommitted).release, VoiceRelease.fill);
  });

  test('松手时还没连上、最后连上：仍带 send', () async {
    final h = Harness(connectWait: const Duration(seconds: 2));
    h.connector.gate = Completer<void>();
    unawaited(h.controller.begin());
    await settle();
    final outcome = h.nextOutcome;
    h.controller.setRelease(VoiceRelease.send);
    await h.controller.end();
    h.connector.gate!.complete();
    await settle();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoiceDone('明天开会。', 'stop'));
    final result = await outcome as VoiceCommitted;
    expect(result.release, VoiceRelease.send);
    expect(result.complete, isTrue);
  });

  test('录音配置：只多打开 iPhone 录音时的震动，格式仍是 16kHz 单声道 PCM', () {
    expect(voiceRecordConfig.encoder, AudioEncoder.pcm16bits);
    expect(voiceRecordConfig.sampleRate, 16000);
    expect(voiceRecordConfig.numChannels, 1);
    expect(voiceRecordConfig.iosConfig.allowHapticsAndSystemSoundsDuringRecording, isTrue);
    expect(voiceRecordConfig.iosConfig.categoryOptions, const IosRecordConfig().categoryOptions);
  });

  test('录音中途 cancel（来电、切后台）：取消并丢弃', () async {
    final h = Harness();
    await h.controller.begin();
    final outcome = h.nextOutcome;
    await h.controller.cancel();
    expect(await outcome, isA<VoiceCancelled>());
    expect(h.conn.closed, isTrue);
  });

  test('松开后超过等待时间还没有 done：用已收到的内容兜底提交', () async {
    final h = Harness(releaseWait: const Duration(milliseconds: 60));
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoicePartial(0, '明天下午'));
    await settle();
    final outcome = h.nextOutcome;
    await h.controller.end();
    final result = await outcome as VoiceCommitted;
    expect(result.text, '明天下午');
    expect(h.conn.closed, isTrue);
  });

  test('最终结果为空：提示没听清（VoiceEmpty）', () async {
    final h = Harness();
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    await settle();
    await h.controller.end();
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('', 'stop'));
    expect(await outcome, isA<VoiceEmpty>());
  });

  test('松开后一直没有任何结果：兜底时也是 VoiceEmpty', () async {
    final h = Harness(releaseWait: const Duration(milliseconds: 50));
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    await settle();
    final outcome = h.nextOutcome;
    await h.controller.end();
    expect(await outcome, isA<VoiceEmpty>());
  });

  test('单次录音到上限：自动按松开处理，提交时带 hitLimit', () async {
    final h = Harness(maxDuration: const Duration(milliseconds: 80));
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoicePartial(0, '说了很久'));
    await Future<void>.delayed(const Duration(milliseconds: 160));
    expect(h.controller.state.value.phase, VoicePhase.finishing);
    expect(h.conn.sent, contains('stop'));
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('说了很久。', 'stop'));
    final result = await outcome as VoiceCommitted;
    expect(result.hitLimit, isTrue);
  });

  test('服务端先到上限：done 的原因是 max_duration 时也带 hitLimit', () async {
    final h = Harness();
    await h.controller.begin();
    final outcome = h.nextOutcome;
    h.conn.serverSends(const VoiceDone('一大段。', 'max_duration'));
    final result = await outcome as VoiceCommitted;
    expect(result.hitLimit, isTrue);
    expect(h.controller.state.value.phase, VoicePhase.idle);
  });

  test('识别文字超过 500 字时原样提交，不截断', () async {
    final h = Harness();
    await h.controller.begin();
    final outcome = h.nextOutcome;
    h.conn.serverSends(VoiceDone('字' * 600, 'stop'));
    expect(((await outcome) as VoiceCommitted).text.length, 600);
  });

  test('录音或整理期间再次 begin 被忽略', () async {
    final h = Harness();
    await h.controller.begin();
    await h.controller.begin();
    expect(h.connector.connections, hasLength(1));
    h.conn.serverSends(const VoiceReady());
    await settle();
    await h.controller.end();
    await h.controller.begin();
    expect(h.connector.connections, hasLength(1));
  });

  test('连接还没就绪就松开：先不发 stop，ready 后补发', () async {
    final h = Harness();
    await h.controller.begin();
    await h.controller.end();
    expect(h.conn.sent, ['start']);
    h.conn.serverSends(const VoiceReady());
    await settle();
    expect(h.conn.sent, ['start', 'stop']);
  });

  // 松手后只等 3 秒就当作「没听清」，连接慢（跨境网络、刚从后台回来）时用户会看到一个误导的提示，
  // 其实是还没连上。连接建立前要多等一会儿，到点仍没连上要说「不可用」，不能说「没听清」。
  test('松开时还没连上：不按没听清处理，继续等连接，连上后补发 start、音频、stop，拿到结果', () async {
    final h = Harness(releaseWait: const Duration(milliseconds: 100), connectWait: const Duration(seconds: 2));
    h.connector.gate = Completer<void>();
    unawaited(h.controller.begin());
    await settle();
    h.capture.push(3200);
    await settle();
    final outcome = h.nextOutcome;
    var finished = false;
    unawaited(outcome.then((_) => finished = true));
    await h.controller.end();

    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(finished, isFalse, reason: '过了 releaseWait 也不能放弃：还没连上');
    expect(h.controller.state.value.phase, VoicePhase.finishing);

    h.connector.gate!.complete();
    await settle();
    h.conn.serverSends(const VoiceReady());
    await settle();
    expect(h.conn.sent, ['start', 'stop']);
    expect(h.conn.audio, isNotEmpty);

    await Future<void>.delayed(const Duration(milliseconds: 60));
    expect(finished, isFalse, reason: '从连上那一刻起重新给服务端 releaseWait 的时间');
    h.conn.serverSends(const VoiceDone('明天开会。', 'stop'));
    final result = await outcome as VoiceCommitted;
    expect(result.text, '明天开会。');
  });

  test('一直连不上：超过 connectWait 提示不可用，不是没听清；迟到的连接被关掉', () async {
    final h = Harness(releaseWait: const Duration(milliseconds: 50), connectWait: const Duration(milliseconds: 300));
    h.connector.gate = Completer<void>();
    unawaited(h.controller.begin());
    await settle();
    h.capture.push(3200);
    await settle();
    final outcome = h.nextOutcome;
    await h.controller.end();

    final result = await outcome;
    expect(result, isA<VoiceFailed>());
    expect((result as VoiceFailed).failure, VoiceFailure.unavailable);

    h.connector.gate!.complete();
    await settle();
    expect(h.conn.closed, isTrue);
    expect(h.conn.sent, isNot(contains('start')));
  });

  test('连上了但服务端一直没结果：从连上起等 releaseWait 后按没听清', () async {
    final h = Harness(releaseWait: const Duration(milliseconds: 80), connectWait: const Duration(seconds: 2));
    h.connector.gate = Completer<void>();
    unawaited(h.controller.begin());
    await settle();
    h.capture.push(3200);
    await settle();
    final outcome = h.nextOutcome;
    await h.controller.end();
    h.connector.gate!.complete();
    await settle();
    h.conn.serverSends(const VoiceReady());
    expect(await outcome, isA<VoiceEmpty>());
  });

  test('录音中连接意外断开：结果携带 unavailable failure', () async {
    final h = Harness();
    await h.controller.begin();
    final outcome = h.nextOutcome;
    h.conn.serverCloses();
    expect((await outcome as VoiceFailed).failure, VoiceFailure.unavailable);
  });

  test('结束后可以再来一次，上一次的内容不会带过来', () async {
    final h = Harness();
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoicePartial(0, '第一次'));
    await settle();
    await h.controller.cancel();
    expect(h.controller.state.value.text, '');

    await h.controller.begin();
    expect(h.connector.connections, hasLength(2));
    expect(h.controller.state.value.text, '');
    expect(h.controller.state.value.phase, VoicePhase.recording);
  });

  test('采集权限检查抛异常：结果携带 unavailable failure，状态回到 idle，不连接', () async {
    final h = Harness();
    h.capture.throwOnPermission = true;
    final outcome = h.nextOutcome;
    await h.controller.begin();
    final result = await outcome as VoiceFailed;
    expect(result.failure, VoiceFailure.unavailable);
    expect(h.capture.started, isFalse);
    expect(h.connector.tokensUsed, isEmpty);
    expect(h.controller.state.value.phase, VoicePhase.idle);
  });

  test('读取访问令牌抛异常：结果携带 unavailable failure，状态回到 idle', () async {
    final h = Harness();
    h.tokens.throwOnAccessToken = true;
    final outcome = h.nextOutcome;
    await h.controller.begin();
    final result = await outcome as VoiceFailed;
    expect(result.failure, VoiceFailure.unavailable);
    expect(h.controller.state.value.phase, VoicePhase.idle);
  });
}
