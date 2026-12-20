import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AwsTranscribeEngine } from './aws-transcribe.engine';
import { EngineCallbacks, EngineEvent } from './speech-engine';

const transcript = (text: string, isPartial: boolean) => ({
  TranscriptEvent: { Transcript: { Results: [{ IsPartial: isPartial, Alternatives: [{ Transcript: text }] }] } },
});

async function* stream(events: unknown[]) {
  for (const event of events) yield event;
}

function setup(source: () => AsyncIterable<unknown>, config: Record<string, unknown> = {}) {
  const sent: { command: { input: Record<string, any> }; options: { abortSignal: AbortSignal } }[] = [];
  const client = {
    send: vi.fn(async (command: never, options: never) => {
      sent.push({ command, options });
      return { TranscriptResultStream: source() };
    }),
  };
  const engine = new AwsTranscribeEngine(new ConfigService(config), client as never);
  const events: EngineEvent[] = [];
  const onDone = vi.fn();
  const onError = vi.fn();
  const callbacks: EngineCallbacks = { onEvent: (event) => events.push(event), onDone, onError };
  return { engine, client, sent, events, onDone, onError, callbacks };
}

describe('AwsTranscribeEngine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('默认用 16kHz 的 PCM 开流、开启中档稳定化，并让 AWS 在中文和英文之间自动识别（支持中英混说）', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]));
    await engine.open(callbacks);
    expect(sent[0].command.input).toMatchObject({
      IdentifyMultipleLanguages: true,
      LanguageOptions: 'zh-CN,en-US',
      PreferredLanguage: 'zh-CN',
      MediaEncoding: 'pcm',
      MediaSampleRateHertz: 16000,
      EnablePartialResultsStabilization: true,
      PartialResultsStability: 'medium',
    });
    expect(sent[0].command.input).not.toHaveProperty('LanguageCode');
  });

  it('只配置一种语言时回到固定语言，不做语言识别', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]), { aws_transcribe: { languages: 'zh-CN' } });
    await engine.open(callbacks);
    expect(sent[0].command.input.LanguageCode).toBe('zh-CN');
    for (const key of ['IdentifyMultipleLanguages', 'LanguageOptions', 'PreferredLanguage']) {
      expect(sent[0].command.input).not.toHaveProperty(key);
    }
  });

  it('语言可以写成逗号分隔的字符串或 YAML 列表，去掉空白和重复', async () => {
    const asString = setup(() => stream([]), { aws_transcribe: { languages: ' en-US , zh-CN,,en-US ' } });
    await asString.engine.open(asString.callbacks);
    expect(asString.sent[0].command.input.LanguageOptions).toBe('en-US,zh-CN');

    const asList = setup(() => stream([]), { aws_transcribe: { languages: ['zh-CN', 'en-US', 'ja-JP'] } });
    await asList.engine.open(asList.callbacks);
    expect(asList.sent[0].command.input.LanguageOptions).toBe('zh-CN,en-US,ja-JP');
  });

  it('优先语言取配置值；不在语言列表里时用列表的第一个', async () => {
    const preferEn = setup(() => stream([]), { aws_transcribe: { preferred_language: 'en-US' } });
    await preferEn.engine.open(preferEn.callbacks);
    expect(preferEn.sent[0].command.input.PreferredLanguage).toBe('en-US');

    const notListed = setup(() => stream([]), { aws_transcribe: { languages: 'en-US,ja-JP', preferred_language: 'zh-CN' } });
    await notListed.engine.open(notListed.callbacks);
    expect(notListed.sent[0].command.input.PreferredLanguage).toBe('en-US');
  });

  it('语言配置为空时用默认的中文加英文', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]), { aws_transcribe: { languages: ' , ' } });
    await engine.open(callbacks);
    expect(sent[0].command.input.LanguageOptions).toBe('zh-CN,en-US');
  });

  it('配置成 off 时不开稳定化', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]), { aws_transcribe: { partial_results_stability: 'off' } });
    await engine.open(callbacks);
    expect(sent[0].command.input).not.toHaveProperty('EnablePartialResultsStabilization');
    expect(sent[0].command.input).not.toHaveProperty('PartialResultsStability');
  });

  it('配置的稳定化档位会传给 AWS', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]), { aws_transcribe: { partial_results_stability: 'high' } });
    await engine.open(callbacks);
    expect(sent[0].command.input.PartialResultsStability).toBe('high');
  });

  it('把 AWS 的结果翻译成事件：每次定稿后段号加 1，流结束时回调 onDone', async () => {
    const { engine, events, onDone, callbacks } = setup(() =>
      stream([
        transcript('明天', true),
        transcript('明天下午', true),
        transcript('明天下午三点开会。', false),
        transcript('带', true),
        transcript('带电脑。', false),
      ]),
    );
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(events).toEqual([
      { type: 'partial', segment: 0, text: '明天' },
      { type: 'partial', segment: 0, text: '明天下午' },
      { type: 'final', segment: 0, text: '明天下午三点开会。' },
      { type: 'partial', segment: 1, text: '带' },
      { type: 'final', segment: 1, text: '带电脑。' },
    ]);
  });

  it('结果里没有候选文字时按空串处理', async () => {
    const { engine, events, onDone, callbacks } = setup(() =>
      stream([{ TranscriptEvent: { Transcript: { Results: [{ IsPartial: false, Alternatives: [] }] } } }]),
    );
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(events).toEqual([{ type: 'final', segment: 0, text: '' }]);
  });

  it('write 和 end 把音频送进 AWS 的音频流', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]));
    const session = await engine.open(callbacks);
    session.write(Buffer.from([1, 2]));
    session.write(Buffer.from([3]));
    session.end();
    const received: number[][] = [];
    for await (const event of sent[0].command.input.AudioStream) {
      received.push([...event.AudioEvent.AudioChunk]);
    }
    expect(received).toEqual([[1, 2], [3]]);
  });

  it('并发配额超限（开流时）：open 照常返回，随后回调 onError(busy)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { engine, client, onError, onDone, callbacks } = setup(() => stream([]));
    client.send.mockRejectedValueOnce(Object.assign(new Error('limit'), { name: 'LimitExceededException' }));
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toMatchObject({ code: 'busy' });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('其他开流错误（如没有凭证）：open 照常返回，随后回调 onError(unavailable)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { engine, client, onError, callbacks } = setup(() => stream([]));
    client.send.mockRejectedValueOnce(new Error('no credentials'));
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toMatchObject({ code: 'unavailable' });
  });

  // AWS 要收到第一段音频才会回应 send。如果 open 等 send 返回才放音频进去，两边就互相等：
  // 线上表现是每次松手都没有结果。
  it('AWS 收到第一段音频才回应：open 不等回应就返回，音频随后流向 AWS，结果照常回调', async () => {
    const received: number[][] = [];
    const client = {
      send: vi.fn(async (command: { input: { AudioStream: AsyncIterable<{ AudioEvent: { AudioChunk: Buffer } }> } }) => {
        const iterator = command.input.AudioStream[Symbol.asyncIterator]();
        const first = await iterator.next();
        if (!first.done) received.push([...first.value.AudioEvent.AudioChunk]);
        return { TranscriptResultStream: stream([transcript('明天开会。', false)]) };
      }),
    };
    const engine = new AwsTranscribeEngine(new ConfigService({}), client as never);
    const events: EngineEvent[] = [];
    const onDone = vi.fn();

    const opened = await Promise.race([
      engine.open({ onEvent: (event) => events.push(event), onDone, onError: vi.fn() }),
      new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 500)),
    ]);
    expect(opened).not.toBe('hung');

    (opened as Awaited<ReturnType<typeof engine.open>>).write(Buffer.from([7, 8]));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(received).toEqual([[7, 8]]);
    expect(events).toEqual([{ type: 'final', segment: 0, text: '明天开会。' }]);
  });

  it('AWS 一直不回应：10 秒后回调 onError(unavailable)，并终止这一路', async () => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const client = { send: vi.fn(() => new Promise(() => undefined)) };
    const engine = new AwsTranscribeEngine(new ConfigService({}), client as never);
    const onError = vi.fn();
    const onDone = vi.fn();
    const session = await engine.open({ onEvent: vi.fn(), onDone, onError });
    session.write(Buffer.from([1]));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(onError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ code: 'unavailable' });
    expect(onDone).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('还没送过音频时不计时：AWS 本来就要收到音频才回应，没音频的超时归会话管', async () => {
    vi.useFakeTimers();
    const client = { send: vi.fn(() => new Promise(() => undefined)) };
    const engine = new AwsTranscribeEngine(new ConfigService({}), client as never);
    const onError = vi.fn();
    await engine.open({ onEvent: vi.fn(), onDone: vi.fn(), onError });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onError).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('AWS 已经回应后不再计时：之后很久才有结果也不会报错', async () => {
    vi.useFakeTimers();
    const client = { send: vi.fn(async () => ({ TranscriptResultStream: stream([]) })) };
    const engine = new AwsTranscribeEngine(new ConfigService({}), client as never);
    const onError = vi.fn();
    const session = await engine.open({ onEvent: vi.fn(), onDone: vi.fn(), onError });
    session.write(Buffer.from([1]));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onError).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('流里出现 LimitExceededException：回调 onError(busy)，且不再回调 onDone', async () => {
    const { engine, onError, onDone, callbacks } = setup(() => stream([{ LimitExceededException: { message: 'x' } }]));
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toMatchObject({ code: 'busy' });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('流中途抛错：回调 onError(unavailable)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    async function* broken() {
      yield transcript('你好', true);
      throw new Error('connection reset');
    }
    const { engine, onError, callbacks } = setup(() => broken());
    await engine.open(callbacks);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.calls[0][0]).toMatchObject({ code: 'unavailable' });
  });

  it('abort 之后：触发 abortSignal，晚到的结果不再回调', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    async function* late() {
      await gate;
      yield transcript('晚了', true);
    }
    const { engine, sent, events, onDone, onError, callbacks } = setup(() => late());
    const session = await engine.open(callbacks);
    session.abort();
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent[0].options.abortSignal.aborted).toBe(true);
    expect(events).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
