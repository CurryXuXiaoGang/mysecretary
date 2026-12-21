import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SpeechEngineError } from './speech-engine';
import { FakeEngine } from './testing/fake-engine';
import { ServerMessage, VoiceSession } from './voice-session';

const flush = () => vi.advanceTimersByTimeAsync(0);
const msg = (obj: unknown) => JSON.stringify(obj);

// 16 位小端 PCM
const pcm = (...samples: number[]) => {
  const buffer = Buffer.alloc(samples.length * 2);
  samples.forEach((value, i) => buffer.writeInt16LE(value, i * 2));
  return buffer;
};

function setup() {
  const engine = new FakeEngine();
  const sent: ServerMessage[] = [];
  let closed = false;
  const onClosed = vi.fn();
  const session = new VoiceSession({
    engine,
    transport: { send: (m) => sent.push(m), close: () => (closed = true) },
    onClosed,
  });
  return { engine, sent, session, onClosed, isClosed: () => closed };
}

async function started() {
  const s = setup();
  s.session.handleText(msg({ type: 'start' }));
  await flush();
  return s;
}

describe('VoiceSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('收到 start 后开引擎，引擎就绪后回复 ready', async () => {
    const { sent, engine } = await started();
    expect(engine.openCount).toBe(1);
    expect(sent).toEqual([{ type: 'ready' }]);
  });

  it('ready 之后的音频帧原样交给引擎', async () => {
    const { session, engine } = await started();
    session.handleBinary(Buffer.from([1, 2]));
    session.handleBinary(Buffer.from([3]));
    expect(engine.sessions[0].written).toEqual([Buffer.from([1, 2]), Buffer.from([3])]);
  });

  it('引擎还没就绪时收到的音频先缓存，ready 后按顺序补发', async () => {
    const engine = new FakeEngine();
    let release!: () => void;
    engine.openGate = new Promise<void>((resolve) => (release = resolve));
    const sent: ServerMessage[] = [];
    const session = new VoiceSession({ engine, transport: { send: (m) => sent.push(m), close: () => undefined }, onClosed: vi.fn() });
    session.handleText(msg({ type: 'start' }));
    session.handleBinary(Buffer.from([1]));
    session.handleBinary(Buffer.from([2]));
    expect(sent).toEqual([]);
    release();
    await flush();
    expect(sent).toEqual([{ type: 'ready' }]);
    expect(engine.sessions[0].written).toEqual([Buffer.from([1]), Buffer.from([2])]);
  });

  it('引擎的中间结果和定稿结果原样转发', async () => {
    const { sent, engine } = await started();
    engine.callbacksList[0].onEvent({ type: 'partial', segment: 0, text: '明天' });
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '明天开会。' });
    expect(sent.slice(1)).toEqual([
      { type: 'partial', segment: 0, text: '明天' },
      { type: 'final', segment: 0, text: '明天开会。' },
    ]);
  });

  it('stop：先结束引擎的音频输入，引擎给出最后结果后才推 done，全文是定稿段按序拼接，然后关闭', async () => {
    const { session, engine, sent, isClosed, onClosed } = await started();
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '你好。' });
    session.handleText(msg({ type: 'stop' }));
    expect(engine.sessions[0].ended).toBe(true);
    expect(sent.some((m) => m.type === 'done')).toBe(false);
    engine.callbacksList[0].onEvent({ type: 'final', segment: 1, text: '再见。' });
    engine.callbacksList[0].onDone();
    expect(sent.at(-1)).toEqual({ type: 'done', text: '你好。再见。', reason: 'stop' });
    expect(isClosed()).toBe(true);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'done' }));
  });

  it('stop 后引擎迟迟不收尾：5 秒后用定稿加当前中间结果兜底推 done', async () => {
    const { session, engine, sent } = await started();
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '你好。' });
    engine.callbacksList[0].onEvent({ type: 'partial', segment: 1, text: '再见' });
    session.handleText(msg({ type: 'stop' }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sent.at(-1)).toEqual({ type: 'done', text: '你好。再见', reason: 'stop' });
  });

  it('cancel：终止引擎，不推送任何消息，关闭连接', async () => {
    const { session, engine, sent, isClosed, onClosed } = await started();
    session.handleText(msg({ type: 'cancel' }));
    expect(engine.sessions[0].aborted).toBe(true);
    expect(sent).toEqual([{ type: 'ready' }]);
    expect(isClosed()).toBe(true);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'cancel' }));
  });

  it('客户端直接断开：终止引擎，不推送消息，记为 disconnect', async () => {
    const { session, engine, sent, onClosed } = await started();
    session.handleClose();
    expect(engine.sessions[0].aborted).toBe(true);
    expect(sent).toEqual([{ type: 'ready' }]);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'disconnect' }));
  });

  it('5 秒内没有 start：关闭连接，不推送消息', async () => {
    const { sent, isClosed, onClosed } = setup();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isClosed()).toBe(true);
    expect(sent).toEqual([]);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'no_start' }));
  });

  it('ready 后 10 秒没有音频：推 idle_timeout 并关闭，每来一块音频重新计时', async () => {
    const { session, sent, engine, isClosed } = await started();
    await vi.advanceTimersByTimeAsync(9_000);
    session.handleBinary(Buffer.from([1]));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(sent.some((m) => m.type === 'error')).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent.at(-1)).toEqual({ type: 'error', code: 'idle_timeout' });
    expect(engine.sessions[0].aborted).toBe(true);
    expect(isClosed()).toBe(true);
  });

  it('引擎一直没就绪：10 秒后推 unavailable 并关闭，之后引擎才就绪也会被立刻终止', async () => {
    const engine = new FakeEngine();
    let release!: () => void;
    engine.openGate = new Promise<void>((resolve) => (release = resolve));
    const sent: ServerMessage[] = [];
    let closed = false;
    const onClosed = vi.fn();
    const session = new VoiceSession({
      engine,
      transport: { send: (m) => sent.push(m), close: () => (closed = true) },
      onClosed,
    });
    session.handleText(msg({ type: 'start' }));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toEqual([{ type: 'error', code: 'unavailable' }]);
    expect(closed).toBe(true);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'unavailable' }));
    release();
    await flush();
    expect(engine.sessions[0].aborted).toBe(true);
  });

  // 线上排查「没听清」时需要知道：手机有没有把音频送上来、是不是一片静音、有没有出结果。只记数字，不记内容。
  it('onClosed 带上这次会话的统计：音频字节、音量峰值、结果条数、文字长度，不含任何内容', async () => {
    const { session, engine, onClosed } = await started();
    session.handleBinary(pcm(100, -300, 50, 0));
    session.handleBinary(pcm(7, -2));
    engine.callbacksList[0].onEvent({ type: 'partial', segment: 0, text: '你好' });
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '你好吗。' });
    session.handleText(msg({ type: 'stop' }));
    engine.callbacksList[0].onDone();

    expect(onClosed).toHaveBeenCalledTimes(1);
    const info = onClosed.mock.calls[0][0];
    expect(info).toMatchObject({ outcome: 'done', audioBytes: 12, audioPeak: 300, results: 2, textChars: 4 });
    expect(info.startAfterMs).toEqual(expect.any(Number));
    expect(JSON.stringify(info)).not.toContain('你好');
  });

  it('一直没发 start：startAfterMs 为 null，其余统计为 0', async () => {
    const { onClosed } = setup();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(onClosed).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'no_start', startAfterMs: null, audioBytes: 0, audioPeak: 0, results: 0, textChars: 0 }),
    );
  });

  it('start 之前收到的音频不算：只统计开始识别之后的', async () => {
    const { session, engine, onClosed } = setup();
    session.handleBinary(pcm(30000));
    session.handleText(msg({ type: 'start' }));
    await flush();
    session.handleBinary(pcm(5));
    session.handleText(msg({ type: 'cancel' }));
    expect(engine.openCount).toBe(1);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ audioBytes: 2, audioPeak: 5 }));
  });

  it('replaceIfNotStarted：还没发 start 时关闭自己并返回 true，记为 replaced；开始之后返回 false', async () => {
    const waiting = setup();
    expect(waiting.session.replaceIfNotStarted()).toBe(true);
    expect(waiting.isClosed()).toBe(true);
    expect(waiting.onClosed).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'replaced' }));

    const running = await started();
    expect(running.session.replaceIfNotStarted()).toBe(false);
    expect(running.isClosed()).toBe(false);
  });

  it('单次识别到 60 秒：按 stop 处理，done 的原因是 max_duration', async () => {
    const { session, engine, sent } = await started();
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(5_000);
      session.handleBinary(Buffer.from([1]));
    }
    expect(engine.sessions[0].ended).toBe(true);
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '说了很久。' });
    engine.callbacksList[0].onDone();
    expect(sent.at(-1)).toEqual({ type: 'done', text: '说了很久。', reason: 'max_duration' });
  });

  it('开引擎时配额超限：推 busy 并关闭', async () => {
    const engine = new FakeEngine();
    engine.openError = new SpeechEngineError('busy');
    const sent: ServerMessage[] = [];
    let closed = false;
    const session = new VoiceSession({ engine, transport: { send: (m) => sent.push(m), close: () => (closed = true) }, onClosed: vi.fn() });
    session.handleText(msg({ type: 'start' }));
    await flush();
    expect(sent).toEqual([{ type: 'error', code: 'busy' }]);
    expect(closed).toBe(true);
  });

  it('开引擎时其他错误：推 unavailable 并关闭', async () => {
    const engine = new FakeEngine();
    engine.openError = new SpeechEngineError('unavailable');
    const sent: ServerMessage[] = [];
    const session = new VoiceSession({ engine, transport: { send: (m) => sent.push(m), close: () => undefined }, onClosed: vi.fn() });
    session.handleText(msg({ type: 'start' }));
    await flush();
    expect(sent).toEqual([{ type: 'error', code: 'unavailable' }]);
  });

  it('识别过程中引擎出错：推 unavailable 并终止', async () => {
    const { engine, sent, isClosed } = await started();
    engine.callbacksList[0].onError(new SpeechEngineError('unavailable'));
    expect(sent.at(-1)).toEqual({ type: 'error', code: 'unavailable' });
    expect(engine.sessions[0].aborted).toBe(true);
    expect(isClosed()).toBe(true);
  });

  it('stop 在引擎还没就绪时到达：就绪后立即结束音频输入', async () => {
    const engine = new FakeEngine();
    let release!: () => void;
    engine.openGate = new Promise<void>((resolve) => (release = resolve));
    const session = new VoiceSession({ engine, transport: { send: () => undefined, close: () => undefined }, onClosed: vi.fn() });
    session.handleText(msg({ type: 'start' }));
    session.handleText(msg({ type: 'stop' }));
    release();
    await flush();
    expect(engine.sessions[0].ended).toBe(true);
  });

  it('引擎还没就绪时 cancel：就绪后立即终止这个引擎会话', async () => {
    const engine = new FakeEngine();
    let release!: () => void;
    engine.openGate = new Promise<void>((resolve) => (release = resolve));
    const session = new VoiceSession({ engine, transport: { send: () => undefined, close: () => undefined }, onClosed: vi.fn() });
    session.handleText(msg({ type: 'start' }));
    session.handleText(msg({ type: 'cancel' }));
    release();
    await flush();
    expect(engine.sessions[0].aborted).toBe(true);
  });

  it('无法解析的文本帧和未知类型被忽略', async () => {
    const { session, sent } = await started();
    session.handleText('not json');
    session.handleText(msg({ type: 'whatever' }));
    expect(sent).toEqual([{ type: 'ready' }]);
  });

  it('重复的 start 被忽略，不会开第二个引擎会话', async () => {
    const { session, engine } = await started();
    session.handleText(msg({ type: 'start' }));
    await flush();
    expect(engine.openCount).toBe(1);
  });
});
