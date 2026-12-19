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

  it('用 zh-CN、16kHz 的 PCM 开流，默认开启中档稳定化', async () => {
    const { engine, sent, callbacks } = setup(() => stream([]));
    await engine.open(callbacks);
    expect(sent[0].command.input).toMatchObject({
      LanguageCode: 'zh-CN',
      MediaEncoding: 'pcm',
      MediaSampleRateHertz: 16000,
      EnablePartialResultsStabilization: true,
      PartialResultsStability: 'medium',
    });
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

  it('并发配额超限（开流时）：open 抛 busy', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { engine, client, callbacks } = setup(() => stream([]));
    client.send.mockRejectedValueOnce(Object.assign(new Error('limit'), { name: 'LimitExceededException' }));
    await expect(engine.open(callbacks)).rejects.toMatchObject({ code: 'busy' });
  });

  it('其他开流错误（如没有凭证）：open 抛 unavailable', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { engine, client, callbacks } = setup(() => stream([]));
    client.send.mockRejectedValueOnce(new Error('no credentials'));
    await expect(engine.open(callbacks)).rejects.toMatchObject({ code: 'unavailable' });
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
