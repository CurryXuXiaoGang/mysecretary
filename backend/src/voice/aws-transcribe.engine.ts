import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  StartStreamTranscriptionCommand,
  TranscribeStreamingClient,
  type AudioStream,
  type LanguageCode,
  type StartStreamTranscriptionCommandInput,
  type StartStreamTranscriptionCommandOutput,
} from '@aws-sdk/client-transcribe-streaming';
import { AudioQueue } from './audio-queue';
import { EngineCallbacks, EngineSession, SpeechEngine, SpeechEngineError } from './speech-engine';

type ClientLike = Pick<TranscribeStreamingClient, 'send'>;
type Stability = 'low' | 'medium' | 'high';
const STABILITIES: readonly string[] = ['low', 'medium', 'high'];
const DEFAULT_LANGUAGES = ['zh-CN', 'en-US'];
const AWS_RESPONSE_TIMEOUT_MS = 10_000;
interface RunState {
  aborted: boolean;
  responded: boolean;
  noResponseTimer?: NodeJS.Timeout;
}
type LanguageParams = Pick<
  StartStreamTranscriptionCommandInput,
  'LanguageCode' | 'IdentifyMultipleLanguages' | 'LanguageOptions' | 'PreferredLanguage'
>;

// 配置可以写成逗号分隔的字符串或 YAML 列表
function parseLanguages(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? raw.split(',') : [];
  const languages = [...new Set(items.map((item) => item.trim()).filter(Boolean))];
  return languages.length > 0 ? languages : DEFAULT_LANGUAGES;
}

// 一种语言：固定用它；两种以上：让 AWS 逐段识别说的是哪种，中英混说也能转写
function languageParamsFor(config: ConfigService): LanguageParams {
  const languages = parseLanguages(config.get('aws_transcribe.languages'));
  if (languages.length === 1) return { LanguageCode: languages[0] as LanguageCode };
  const preferred = config.get<string>('aws_transcribe.preferred_language') ?? DEFAULT_LANGUAGES[0];
  return {
    IdentifyMultipleLanguages: true,
    LanguageOptions: languages.join(','),
    PreferredLanguage: (languages.includes(preferred) ? preferred : languages[0]) as LanguageCode,
  };
}

async function* toAudioEvents(queue: AudioQueue): AsyncGenerator<AudioStream> {
  for await (const chunk of queue) {
    yield { AudioEvent: { AudioChunk: chunk } };
  }
}

function toEngineError(error: unknown): SpeechEngineError {
  if (error instanceof SpeechEngineError) return error;
  const name = (error as { name?: string } | null)?.name;
  return new SpeechEngineError(name === 'LimitExceededException' ? 'busy' : 'unavailable', name);
}

export class AwsTranscribeEngine extends SpeechEngine {
  private readonly logger = new Logger(AwsTranscribeEngine.name);
  private readonly client: ClientLike;
  private readonly stability: Stability | undefined;
  private readonly languageParams: LanguageParams;

  constructor(config: ConfigService, client?: ClientLike) {
    super();
    const region = config.get<string>('aws_transcribe.region') ?? 'ap-southeast-1';
    const stability = config.get<string>('aws_transcribe.partial_results_stability') ?? 'medium';
    this.stability = STABILITIES.includes(stability) ? (stability as Stability) : undefined;
    this.languageParams = languageParamsFor(config);
    this.client = client ?? new TranscribeStreamingClient({ region });
  }

  // AWS 要收到第一段音频才会回应 send。这里如果等它返回，调用方就没法把音频放进来，两边互相等；
  // 所以先把会话交出去，开流的结果在后台处理：失败和长时间不回应都走 onError。
  async open(callbacks: EngineCallbacks): Promise<EngineSession> {
    const queue = new AudioQueue();
    const abort = new AbortController();
    const state: RunState = { aborted: false, responded: false };
    void this.run(queue, abort, state, callbacks);
    return {
      write: (chunk) => {
        queue.push(chunk);
        // 从送入第一段音频开始算：没有音频时 AWS 本来就不会回应，那种超时归会话管
        state.noResponseTimer ??= setTimeout(() => {
          if (state.aborted || state.responded) return;
          state.aborted = true;
          abort.abort();
          queue.close();
          callbacks.onError(this.report(new SpeechEngineError('unavailable', 'NoResponse')));
        }, AWS_RESPONSE_TIMEOUT_MS);
      },
      end: () => queue.close(),
      abort: () => {
        state.aborted = true;
        clearTimeout(state.noResponseTimer);
        abort.abort();
        queue.close();
      },
    };
  }

  private async run(queue: AudioQueue, abort: AbortController, state: RunState, callbacks: EngineCallbacks) {
    let output: StartStreamTranscriptionCommandOutput;
    try {
      output = await this.client.send(
        new StartStreamTranscriptionCommand({
          ...this.languageParams,
          MediaEncoding: 'pcm',
          MediaSampleRateHertz: 16000,
          AudioStream: toAudioEvents(queue),
          ...(this.stability && { EnablePartialResultsStabilization: true, PartialResultsStability: this.stability }),
        }),
        { abortSignal: abort.signal },
      );
    } catch (error) {
      clearTimeout(state.noResponseTimer);
      if (!state.aborted) callbacks.onError(this.report(error));
      return;
    }
    state.responded = true;
    clearTimeout(state.noResponseTimer);
    await this.consume(output, callbacks, () => state.aborted);
  }

  // AWS 的每条结果要么是当前段的中间结果，要么是当前段的定稿；段号按定稿次数自己数，不依赖 AWS 返回的 ID
  private async consume(output: StartStreamTranscriptionCommandOutput, callbacks: EngineCallbacks, isAborted: () => boolean) {
    let segment = 0;
    try {
      for await (const event of output.TranscriptResultStream ?? []) {
        if (isAborted()) return;
        if (event.TranscriptEvent) {
          for (const result of event.TranscriptEvent.Transcript?.Results ?? []) {
            const text = result.Alternatives?.[0]?.Transcript ?? '';
            if (result.IsPartial === false) {
              callbacks.onEvent({ type: 'final', segment, text });
              segment += 1;
            } else {
              callbacks.onEvent({ type: 'partial', segment, text });
            }
          }
        } else if (event.LimitExceededException) {
          callbacks.onError(new SpeechEngineError('busy', 'LimitExceededException'));
          return;
        } else {
          callbacks.onError(new SpeechEngineError('unavailable'));
          return;
        }
      }
      if (!isAborted()) callbacks.onDone();
    } catch (error) {
      if (!isAborted()) callbacks.onError(this.report(error));
    }
  }

  private report(error: unknown): SpeechEngineError {
    const engineError = toEngineError(error);
    this.logger.warn(`Transcribe 错误：${engineError.message}`);
    return engineError;
  }
}
