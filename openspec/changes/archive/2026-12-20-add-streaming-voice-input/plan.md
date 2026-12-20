# 流式语音输入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 聊天输入框的「按住说话」在 iOS 和 Android 上统一为：说话时文字实时出现在输入框，松开后带标点的文字留在输入框里，用户改完再手动发送。

**Architecture:** 手机采集 16kHz 单声道 PCM，经 WebSocket（`/api/voice/transcribe`）发给 NestJS 后端；后端把音频转给 AWS Transcribe 流式识别（zh-CN，新加坡区），把中间结果和定稿结果推回手机。后端把识别引擎藏在一个很薄的抽象后面（只实现 AWS），会话协议（超时、上限、并发、错误码）与引擎、与网络层分开，各自可单测。手机端的状态机（`VoiceInputController`）也与界面、录音、网络分开，用假实现单测。

**Tech Stack:** 后端 NestJS 12 + TypeScript + vitest，`ws`（WebSocket 服务端）、`@aws-sdk/client-transcribe-streaming`；前端 Flutter 3.47（Dart 3.13）+ Riverpod + `record` 7.2.0（麦克风 PCM 流）+ `web_socket_channel` 3.0.3；部署 CloudFormation。

**Spec:** `openspec/changes/add-streaming-voice-input/` 下的 `proposal.md`、`design.md`、`specs/voice/input/spec.md`、`tasks.md`。实现前先读这四份；本计划按它们的决定写，不重复论证。

## Global Constraints

下面每一条都是整个计划的硬约束，每个任务的要求都隐含包含这一节。数值和文案与规格逐字一致。

- 所有文档、注释、提交信息、界面文案一律用中文；OpenSpec 里的 `### Requirement:`、`#### Scenario:`、`SHALL/MUST`、`WHEN/THEN` 保持英文。注释默认不写，只在原因不明显时写一行。
- 接口都在 `/api` 前缀下；语音转写接口路径固定为 `/api/voice/transcribe`，WebSocket。
- 音频格式：16 位小端 PCM、16kHz、单声道；每块 3200 字节（100 毫秒）。
- 协议消息（文本帧，JSON）：客户端 `{"type":"start"}`、`{"type":"stop"}`、`{"type":"cancel"}`；服务端 `{"type":"ready"}`、`{"type":"partial","segment":n,"text":"…"}`、`{"type":"final","segment":n,"text":"…"}`、`{"type":"done","text":"…","reason":"stop"|"max_duration"}`、`{"type":"error","code":"busy"|"idle_timeout"|"unavailable"}`。`segment` 从 0 开始，每遇到一次定稿加 1。
- 服务端限制：握手后 5 秒内要有 `start`；`ready` 后 10 秒内要有音频（每来一块音频重新计时）；单次识别最长 60 秒；`stop` 之后最多等 5 秒收尾；每个用户同一时刻最多 1 路。
- 客户端：上滑取消阈值 80 逻辑像素；松开后最多等 3 秒；单次录音最长 60 秒。
- 六条提示文案（逐字）：「需要麦克风权限才能语音输入，请在系统设置中开启」「语音服务繁忙，请稍后再试或改用键盘输入」「没听到声音，请再说一次」「语音识别暂时不可用，请改用键盘输入」「没听清，请再说一次」「已达到 60 秒上限」。
- 握手被 HTTP 401 拒绝时，客户端刷新一次令牌并重连一次；仍失败按「语音识别暂时不可用」处理。
- 识别出的文字写入输入框时不截断，超过 500 字（`AppConfig.maxTextLength`）只在点击发送时沿用「内容太长，请精简或分成几条说」。
- 语音填入的文字发送时 `inputType: 2`（即使被改过），发送后复位为 1；输入框被清空也复位为 1。
- 音频和识别文字只在内存中转：不写磁盘、不入库；日志只记连接开始和结束、时长、错误码，不记任何识别文字。
- 保留原生通道 `com.example.mysecretary/speech` 和它上面的 `getTimezone`（登录流程用）。
- 不改「AI 回复朗读」（`voiceReplyEnabled`、`flutter_tts`）的行为，只在录音开始时停止播报，并在录音结束后重设 iOS 的朗读音频会话。
- 样式只通过 `context.colors`、`AppText`、`AppRadius` 取值，不写裸色值（`Colors.transparent` 沿用现有写法除外）。
- 配置：`aws_transcribe.region`（默认 `ap-southeast-1`）、`aws_transcribe.partial_results_stability`（`low`、`medium`、`high`，`off` 关闭，默认 `medium`）；凭证走 AWS 默认凭证链，不写进配置、镜像或日志。没有数据库改动。
- 工具链：后端在 `backend/` 下用 `npx vitest run <文件>`、`npm test`、`npm run build`、`npm run lint`；前端在 `frontend/` 下用 `flutter test <文件>`、`flutter analyze`；Flutter 3.47.2、Dart 3.13。

## 与 tasks.md 的对应

本计划的 `Task N.M` 与 `tasks.md` 的 `N.M` 一一对应，顺序也是依赖顺序。`Task 1.2`、`Task 8.x` 需要你（用户）操作，其余由代理完成。每个任务结束时提交一次（中文提交信息，一句话说明为什么），**不要推送**，是否开 PR 由用户决定。

## 分支与 PR 建议

在新分支上做（例如 `git switch -c voice-streaming-input`）。为了配合任务角色必须手动发布这件事（见 Task 3.1 和 Task 8.4），建议拆成三个 PR，按这个顺序合并：

1. **PR-A（只有云端权限）**：Task 3.1。
2. **PR-B（后端）**：Task 1.1、2.1、2.2、4.1。
3. **PR-C（客户端和文档）**：Task 5.1 到 5.4、6.1 到 6.3、7.1。

Task 1.2 的脚本随 PR-B 提交。

## File Structure

后端新增 `backend/src/voice/` 目录，一个文件一个职责：

| 文件 | 职责 |
|---|---|
| `speech-engine.ts` | 识别引擎的抽象：`SpeechEngine`、`EngineSession`、`EngineEvent`、`SpeechEngineError` |
| `audio-queue.ts` | 把推送的音频块变成 AWS SDK 要的异步迭代器 |
| `aws-transcribe.engine.ts` | AWS Transcribe 流式适配器，把 AWS 结果翻译成 `EngineEvent` |
| `voice-session.ts` | 一次连接的协议状态机：`start`、音频、`stop`、`cancel`、各种超时和上限、拼接全文 |
| `voice-auth.ts` | 握手鉴权：和 `JwtAuthGuard` 同样的规则，返回用户 id |
| `voice.gateway.ts` | 挂在 HTTP 服务升级事件上的 WebSocket 网关，每用户 1 路 |
| `voice.module.ts` | Nest 模块，注册到 `AppModule` |
| `testing/fake-engine.ts` | 单测和集成测试共用的假引擎 |
| `scripts/transcribe-wav.mjs`（在 `backend/` 下） | 用真实录音试 AWS 的一次性脚本 |

前端新增：

| 文件 | 职责 |
|---|---|
| `lib/services/voice/voice_protocol.dart` | 客户端文本帧常量、服务端消息解析、WebSocket 地址换算 |
| `lib/services/voice/transcript_assembler.dart` | 定稿段和当前中间结果拼成输入框文字 |
| `lib/services/voice/pcm_chunker.dart` | 把任意大小的 PCM 凑成 3200 字节一块 |
| `lib/services/voice/voice_tokens.dart` | 令牌来源的抽象和 `ApiService` 适配 |
| `lib/services/voice/voice_connection.dart` | 连接和连接器的抽象，`WebSocketVoiceConnector` 实现 |
| `lib/services/voice/audio_capture.dart` | 麦克风采集的抽象和 `record` 实现 |
| `lib/services/voice/voice_input_controller.dart` | 一次按住说话的状态机，不依赖界面 |
| `lib/pages/chat/widgets/voice_mic_button.dart` | 按住说话的麦克风按钮（指针事件、上滑取消） |
| `lib/pages/chat/widgets/voice_status_line.dart` | 输入框上方的一行状态提示 |

修改：`frontend/lib/pages/chat/chat_page.dart`、`frontend/lib/services/api_service.dart`、`frontend/pubspec.yaml`、`frontend/ios/Runner/AppDelegate.swift`、`frontend/ios/Runner/Info.plist`、`frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt`、`backend/src/app.module.ts`、`backend/config.example.yaml`、`backend/src/legal/seeds/privacy.html`、`backend/src/legal/legal.seed.ts`、`deploy/cfn/app.yaml` 和若干文档。

---

## 1. 后端：识别引擎

### Task 1.1: 引擎抽象、音频队列与 AWS 适配器

**Files:**
- Modify: `backend/package.json`、`backend/package-lock.json`（由 `npm install` 修改）
- Modify: `backend/config.example.yaml`（`aws_ses` 一节之后）
- Create: `backend/src/voice/speech-engine.ts`
- Create: `backend/src/voice/audio-queue.ts`
- Create: `backend/src/voice/aws-transcribe.engine.ts`
- Test: `backend/src/voice/audio-queue.spec.ts`
- Test: `backend/src/voice/aws-transcribe.engine.spec.ts`

**Interfaces:**
- Consumes: 无。
- Produces（后面的任务依赖这些名字和签名）：

```ts
// speech-engine.ts
export type EngineEvent =
  | { type: 'partial'; segment: number; text: string }
  | { type: 'final'; segment: number; text: string };
export type EngineErrorCode = 'busy' | 'unavailable';
export class SpeechEngineError extends Error { constructor(code: EngineErrorCode, message?: string); readonly code: EngineErrorCode }
export interface EngineCallbacks {
  onEvent(event: EngineEvent): void;
  onDone(): void;                       // end() 之后，引擎给出了全部结果
  onError(error: SpeechEngineError): void; // 流建立之后出现的错误
}
export interface EngineSession { write(chunk: Buffer): void; end(): void; abort(): void }
export abstract class SpeechEngine { abstract open(callbacks: EngineCallbacks): Promise<EngineSession> } // 失败抛 SpeechEngineError
// audio-queue.ts
export class AudioQueue implements AsyncIterable<Buffer> { push(chunk: Buffer): void; close(): void }
// aws-transcribe.engine.ts
export class AwsTranscribeEngine extends SpeechEngine { constructor(config: ConfigService, client?: Pick<TranscribeStreamingClient, 'send'>) }
```

- [ ] **Step 1: 安装依赖**

```bash
cd backend && npm install --legacy-peer-deps @aws-sdk/client-transcribe-streaming@^3.1194.0 ws@^8.23.4 && npm install -D --legacy-peer-deps @types/ws@^8.18.2
```

`--legacy-peer-deps` 是必须的：项目已有的 `ioredis@6` 和 `typeorm@1.1.0` 的可选 peer 依赖 `ioredis@^5` 冲突，不加会报 ERESOLVE（和本次新增的依赖无关）。

预期：命令成功，`package.json` 的 `dependencies` 多了 `@aws-sdk/client-transcribe-streaming`、`ws`，`devDependencies` 多了 `@types/ws`。

- [ ] **Step 2: 写 `AudioQueue` 的失败测试**

创建 `backend/src/voice/audio-queue.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { AudioQueue } from './audio-queue';

const buf = (...bytes: number[]) => Buffer.from(bytes);

async function take(queue: AudioQueue, count: number): Promise<Buffer[]> {
  const out: Buffer[] = [];
  const iterator = queue[Symbol.asyncIterator]();
  for (let i = 0; i < count; i++) {
    const result = await iterator.next();
    if (result.done) break;
    out.push(result.value);
  }
  return out;
}

describe('AudioQueue', () => {
  it('先推后取：按推入顺序拿到', async () => {
    const queue = new AudioQueue();
    queue.push(buf(1));
    queue.push(buf(2));
    expect(await take(queue, 2)).toEqual([buf(1), buf(2)]);
  });

  it('先取后推：等数据到来', async () => {
    const queue = new AudioQueue();
    const pending = take(queue, 1);
    queue.push(buf(9));
    expect(await pending).toEqual([buf(9)]);
  });

  it('close 之后：已缓存的先取完，然后结束', async () => {
    const queue = new AudioQueue();
    queue.push(buf(1));
    queue.close();
    const iterator = queue[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toEqual(buf(1));
    expect((await iterator.next()).done).toBe(true);
  });

  it('正在等待时 close：迭代立即结束', async () => {
    const queue = new AudioQueue();
    const pending = queue[Symbol.asyncIterator]().next();
    queue.close();
    expect((await pending).done).toBe(true);
  });

  it('close 之后再推入的数据被丢弃', async () => {
    const queue = new AudioQueue();
    queue.close();
    queue.push(buf(1));
    expect(await take(queue, 1)).toEqual([]);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd backend && npx vitest run src/voice/audio-queue.spec.ts`
Expected: FAIL，提示找不到 `./audio-queue`。

- [ ] **Step 4: 实现 `AudioQueue`**

创建 `backend/src/voice/audio-queue.ts`：

```ts
// AWS SDK 要一个由它来「拉」的异步迭代器，而手机的音频是「推」过来的，这里做转换。
export class AudioQueue implements AsyncIterable<Buffer> {
  private readonly buffered: Buffer[] = [];
  private waiting: ((result: IteratorResult<Buffer>) => void) | null = null;
  private closed = false;

  push(chunk: Buffer): void {
    if (this.closed) return;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: chunk, done: false });
      return;
    }
    this.buffered.push(chunk);
  }

  close(): void {
    this.closed = true;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<Buffer> {
    return {
      next: () => {
        const chunk = this.buffered.shift();
        if (chunk) return Promise.resolve<IteratorResult<Buffer>>({ value: chunk, done: false });
        if (this.closed) return Promise.resolve<IteratorResult<Buffer>>({ value: undefined, done: true });
        return new Promise<IteratorResult<Buffer>>((resolve) => {
          this.waiting = resolve;
        });
      },
    };
  }
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/voice/audio-queue.spec.ts`
Expected: PASS（5 个测试）。

- [ ] **Step 6: 写引擎抽象**

创建 `backend/src/voice/speech-engine.ts`：

```ts
export type EngineEvent =
  | { type: 'partial'; segment: number; text: string }
  | { type: 'final'; segment: number; text: string };

export type EngineErrorCode = 'busy' | 'unavailable';

export class SpeechEngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'SpeechEngineError';
  }
}

export interface EngineCallbacks {
  onEvent(event: EngineEvent): void;
  // end() 之后，引擎给出了全部结果
  onDone(): void;
  // 流建立之后出现的错误；建立流时的错误由 open() 抛出
  onError(error: SpeechEngineError): void;
}

export interface EngineSession {
  write(chunk: Buffer): void;
  end(): void;
  abort(): void;
}

export abstract class SpeechEngine {
  // 成功返回即表示可以开始送音频；失败抛 SpeechEngineError
  abstract open(callbacks: EngineCallbacks): Promise<EngineSession>;
}
```

- [ ] **Step 7: 写 AWS 适配器的失败测试**

创建 `backend/src/voice/aws-transcribe.engine.spec.ts`：

```ts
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
```

- [ ] **Step 8: 运行，确认失败**

Run: `cd backend && npx vitest run src/voice/aws-transcribe.engine.spec.ts`
Expected: FAIL，提示找不到 `./aws-transcribe.engine`。

- [ ] **Step 9: 实现 AWS 适配器**

创建 `backend/src/voice/aws-transcribe.engine.ts`：

```ts
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  StartStreamTranscriptionCommand,
  TranscribeStreamingClient,
  type AudioStream,
  type StartStreamTranscriptionCommandOutput,
} from '@aws-sdk/client-transcribe-streaming';
import { AudioQueue } from './audio-queue';
import { EngineCallbacks, EngineSession, SpeechEngine, SpeechEngineError } from './speech-engine';

type ClientLike = Pick<TranscribeStreamingClient, 'send'>;
type Stability = 'low' | 'medium' | 'high';
const STABILITIES: readonly string[] = ['low', 'medium', 'high'];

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

  constructor(config: ConfigService, client?: ClientLike) {
    super();
    const region = config.get<string>('aws_transcribe.region') ?? 'ap-southeast-1';
    const stability = config.get<string>('aws_transcribe.partial_results_stability') ?? 'medium';
    this.stability = STABILITIES.includes(stability) ? (stability as Stability) : undefined;
    this.client = client ?? new TranscribeStreamingClient({ region });
  }

  async open(callbacks: EngineCallbacks): Promise<EngineSession> {
    const queue = new AudioQueue();
    const abort = new AbortController();
    let aborted = false;

    let output: StartStreamTranscriptionCommandOutput;
    try {
      output = await this.client.send(
        new StartStreamTranscriptionCommand({
          LanguageCode: 'zh-CN',
          MediaEncoding: 'pcm',
          MediaSampleRateHertz: 16000,
          AudioStream: toAudioEvents(queue),
          ...(this.stability && { EnablePartialResultsStabilization: true, PartialResultsStability: this.stability }),
        }),
        { abortSignal: abort.signal },
      );
    } catch (error) {
      throw this.report(error);
    }

    void this.consume(output, callbacks, () => aborted);

    return {
      write: (chunk) => queue.push(chunk),
      end: () => queue.close(),
      abort: () => {
        aborted = true;
        abort.abort();
        queue.close();
      },
    };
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
```

- [ ] **Step 10: 运行，确认通过，并检查构建和 lint**

Run: `cd backend && npx vitest run src/voice && npm run build && npm run lint`
Expected: 测试全部 PASS；`npm run build` 无编译错误；`npm run lint` 无新增告警。若 `StartStreamTranscriptionCommandOutput` 或 `AudioStream` 的导入报类型错误，用 `grep -n "export" node_modules/@aws-sdk/client-transcribe-streaming/dist-types/index.d.ts` 确认导出名，改成 SDK 实际导出的名字。

- [ ] **Step 11: 写配置样例**

在 `backend/config.example.yaml` 里，把

```yaml
aws_ses:
  region: "us-east-1"
  # 已在 SES 中验证的发件地址或域名下的地址
  from_address: "no-reply@your-domain.com"
```

替换为（保留原有四行，后面追加一节）：

```yaml
aws_ses:
  region: "us-east-1"
  # 已在 SES 中验证的发件地址或域名下的地址
  from_address: "no-reply@your-domain.com"

# ---- AWS Transcribe（聊天页「按住说话」的流式识别）----
# 凭证不写在这里，走 AWS 默认凭证链：环境变量、AWS_PROFILE 或任务角色。
# 需要 transcribe:StartStreamTranscription 权限。整节都可以不写，不写时用下面的默认值。
aws_transcribe:
  region: "ap-southeast-1"
  # 部分结果稳定化：low | medium | high；high 出字更快但略不准；off 关闭。
  partial_results_stability: "medium"
```

- [ ] **Step 12: 提交**

```bash
git add backend/package.json backend/package-lock.json backend/config.example.yaml backend/src/voice
git commit -m "后端：新增语音识别引擎抽象和 AWS Transcribe 流式适配器"
```

---

### Task 1.2: 用真实录音验证 AWS 中文标点和延迟（需要你操作）

这一步决定后面的任务要不要继续：规格要求「松开后得到带标点的文字」，而 AWS 文档没写 zh-CN 流式是否输出中文标点。

**Files:**
- Create: `backend/scripts/transcribe-wav.mjs`

**Interfaces:**
- Consumes: Task 1.1 安装的 `@aws-sdk/client-transcribe-streaming`。
- Produces: 无（一次性脚本，也留作以后比较厂商的工具）。

- [ ] **Step 1: 写脚本**

创建 `backend/scripts/transcribe-wav.mjs`：

```js
// 用一段真实录音试 AWS Transcribe 的中文流式识别：看标点、首字延迟、音频结束后的等待时间。
// 用法（在 backend 目录）：node scripts/transcribe-wav.mjs <文件.pcm> [region]
// 文件要求：16kHz、单声道、16 位小端 PCM，没有文件头。用 ffmpeg 转换：
//   ffmpeg -i 录音.m4a -f s16le -ar 16000 -ac 1 录音.pcm
// 凭证走 AWS 默认凭证链（例如 AWS_PROFILE=xxx），需要 transcribe:StartStreamTranscription 权限。
import { readFileSync } from 'node:fs';
import { StartStreamTranscriptionCommand, TranscribeStreamingClient } from '@aws-sdk/client-transcribe-streaming';

const [file, region = 'ap-southeast-1'] = process.argv.slice(2);
if (!file) {
  console.error('用法：node scripts/transcribe-wav.mjs <文件.pcm> [region]');
  process.exit(1);
}

const pcm = readFileSync(file);
const CHUNK_BYTES = 3200;
const startedAt = Date.now();
let audioEndedAt = 0;
let firstTextAt = 0;
const finals = [];

async function* audio() {
  for (let i = 0; i < pcm.length; i += CHUNK_BYTES) {
    yield { AudioEvent: { AudioChunk: pcm.subarray(i, i + CHUNK_BYTES) } };
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  audioEndedAt = Date.now();
}

const client = new TranscribeStreamingClient({ region });
const output = await client.send(
  new StartStreamTranscriptionCommand({
    LanguageCode: 'zh-CN',
    MediaEncoding: 'pcm',
    MediaSampleRateHertz: 16000,
    EnablePartialResultsStabilization: true,
    PartialResultsStability: 'medium',
    AudioStream: audio(),
  }),
);

for await (const event of output.TranscriptResultStream) {
  for (const result of event.TranscriptEvent?.Transcript?.Results ?? []) {
    const text = result.Alternatives?.[0]?.Transcript ?? '';
    if (!firstTextAt && text) firstTextAt = Date.now();
    console.log(`${String(Date.now() - startedAt).padStart(6)}ms ${result.IsPartial ? '中间' : '定稿'} ${text}`);
    if (!result.IsPartial) finals.push(text);
  }
}

const full = finals.join('');
console.log(`\n全文：${full}`);
console.log(`含全角标点：${/[，。？！、；：]/.test(full) ? '是' : '否'}`);
console.log(`首字延迟：${firstTextAt ? firstTextAt - startedAt : '没有结果'} ms`);
console.log(`音频结束后到流结束：${Date.now() - audioEndedAt} ms`);
```

- [ ] **Step 2: 你录一段 15 秒左右的普通话**

用手机的语音备忘录，说一段日程类的话，里面包含：时间（「下周三下午三点半」）、人名、一个英文词、一次中间停顿。例如：「下周三下午三点半提醒我给王总回电话。另外周五去国贸三期找 Tom 签合同。」

转换格式：

```bash
ffmpeg -i 录音.m4a -f s16le -ar 16000 -ac 1 /tmp/sample.pcm
```

- [ ] **Step 3: 运行脚本**

```bash
cd backend && AWS_PROFILE=<你的 profile> node scripts/transcribe-wav.mjs /tmp/sample.pcm
```

Expected：先逐行打印中间结果和定稿，最后打印全文、「含全角标点」、首字延迟、音频结束后的等待时间。

- [ ] **Step 4: 判断并记录**

- 「含全角标点：是」→ 记下首字延迟和音频结束后的等待时间（这是设计里「松开后等待」的第一个真实数据），继续后面的任务。
- 「含全角标点：否」→ **停下来**，把输出贴给我，按 `design.md` 的风险一节商量：让后端用现有 LLM 补标点、接受无标点，或换厂商。不要继续做 Task 2.1 以后的任务。

- [ ] **Step 5: 提交**

```bash
git add backend/scripts/transcribe-wav.mjs
git commit -m "后端：新增用真实录音试 AWS 中文流式识别的脚本，用来确认标点和延迟"
```

---

## 2. 后端：语音会话与网关

### Task 2.1: VoiceSession

**Files:**
- Create: `backend/src/voice/voice-session.ts`
- Create: `backend/src/voice/testing/fake-engine.ts`
- Test: `backend/src/voice/voice-session.spec.ts`

**Interfaces:**
- Consumes（Task 1.1）：`SpeechEngine`、`EngineSession`、`EngineCallbacks`、`EngineEvent`、`SpeechEngineError`。
- Produces：

```ts
// voice-session.ts
export type ServerMessage =
  | { type: 'ready' }
  | { type: 'partial'; segment: number; text: string }
  | { type: 'final'; segment: number; text: string }
  | { type: 'done'; text: string; reason: 'stop' | 'max_duration' }
  | { type: 'error'; code: 'busy' | 'idle_timeout' | 'unavailable' };
export interface VoiceTransport { send(message: ServerMessage): void; close(): void } // close 要可重复调用
export interface VoiceLimits { maxDurationMs: number; startTimeoutMs: number; idleAudioTimeoutMs: number; finishTimeoutMs: number }
export const DEFAULT_VOICE_LIMITS: VoiceLimits; // 60_000 / 5_000 / 10_000 / 5_000
export interface VoiceSessionDeps { engine: SpeechEngine; transport: VoiceTransport; limits?: VoiceLimits; onClosed(info: { durationMs: number; outcome: string }): void }
export class VoiceSession { constructor(deps: VoiceSessionDeps); handleText(raw: string): void; handleBinary(chunk: Buffer): void; handleClose(): void }
// testing/fake-engine.ts
export class FakeEngineSession implements EngineSession { written: Buffer[]; ended: boolean; aborted: boolean }
export class FakeEngine extends SpeechEngine { sessions: FakeEngineSession[]; callbacksList: EngineCallbacks[]; openError: SpeechEngineError | null; openGate: Promise<void> | null; openCount: number }
```

- [ ] **Step 1: 写假引擎（测试支持代码）**

创建 `backend/src/voice/testing/fake-engine.ts`：

```ts
import { EngineCallbacks, EngineSession, SpeechEngine, SpeechEngineError } from '../speech-engine';

export class FakeEngineSession implements EngineSession {
  written: Buffer[] = [];
  ended = false;
  aborted = false;

  write(chunk: Buffer): void {
    this.written.push(chunk);
  }
  end(): void {
    this.ended = true;
  }
  abort(): void {
    this.aborted = true;
  }
}

export class FakeEngine extends SpeechEngine {
  sessions: FakeEngineSession[] = [];
  callbacksList: EngineCallbacks[] = [];
  openError: SpeechEngineError | null = null;
  openGate: Promise<void> | null = null;
  openCount = 0;

  async open(callbacks: EngineCallbacks): Promise<EngineSession> {
    this.openCount += 1;
    if (this.openGate) await this.openGate;
    if (this.openError) throw this.openError;
    const session = new FakeEngineSession();
    this.sessions.push(session);
    this.callbacksList.push(callbacks);
    return session;
  }
}
```

- [ ] **Step 2: 写 VoiceSession 的失败测试**

创建 `backend/src/voice/voice-session.spec.ts`：

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SpeechEngineError } from './speech-engine';
import { FakeEngine } from './testing/fake-engine';
import { ServerMessage, VoiceSession } from './voice-session';

const flush = () => vi.advanceTimersByTimeAsync(0);
const msg = (obj: unknown) => JSON.stringify(obj);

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
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd backend && npx vitest run src/voice/voice-session.spec.ts`
Expected: FAIL，提示找不到 `./voice-session`。

- [ ] **Step 4: 实现 VoiceSession**

创建 `backend/src/voice/voice-session.ts`：

```ts
import { EngineEvent, EngineSession, SpeechEngine, SpeechEngineError } from './speech-engine';

export type ServerMessage =
  | { type: 'ready' }
  | { type: 'partial'; segment: number; text: string }
  | { type: 'final'; segment: number; text: string }
  | { type: 'done'; text: string; reason: 'stop' | 'max_duration' }
  | { type: 'error'; code: 'busy' | 'idle_timeout' | 'unavailable' };

export interface VoiceTransport {
  send(message: ServerMessage): void;
  // 会被重复调用，实现要幂等
  close(): void;
}

export interface VoiceLimits {
  maxDurationMs: number;
  startTimeoutMs: number;
  idleAudioTimeoutMs: number;
  finishTimeoutMs: number;
}

export const DEFAULT_VOICE_LIMITS: VoiceLimits = {
  maxDurationMs: 60_000,
  startTimeoutMs: 5_000,
  idleAudioTimeoutMs: 10_000,
  finishTimeoutMs: 5_000,
};

export interface VoiceSessionDeps {
  engine: SpeechEngine;
  transport: VoiceTransport;
  limits?: VoiceLimits;
  onClosed(info: { durationMs: number; outcome: string }): void;
}

type Phase = 'awaiting_start' | 'opening' | 'streaming' | 'finishing' | 'closed';
type StopReason = 'stop' | 'max_duration';

// 引擎还没就绪时最多缓存这么多块音频（约 20 秒），防止异常客户端撑爆内存
const MAX_PENDING_CHUNKS = 200;

export class VoiceSession {
  private phase: Phase = 'awaiting_start';
  private readonly limits: VoiceLimits;
  private engineSession: EngineSession | null = null;
  private readonly finals: string[] = [];
  private currentPartial = '';
  private pendingAudio: Buffer[] = [];
  private stopRequested: StopReason | null = null;
  private finishReason: StopReason = 'stop';
  private startedAt = 0;
  private startTimer: NodeJS.Timeout | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private maxTimer: NodeJS.Timeout | undefined;
  private finishTimer: NodeJS.Timeout | undefined;

  constructor(private readonly deps: VoiceSessionDeps) {
    this.limits = deps.limits ?? DEFAULT_VOICE_LIMITS;
    this.startTimer = setTimeout(() => this.close('no_start'), this.limits.startTimeoutMs);
  }

  // 用 getter 读阶段，减少编译器对阶段的类型收窄；但 start() 里先赋值再 await 之后仍会被收窄，那一处要用类型断言还原
  private get current(): Phase {
    return this.phase;
  }

  handleText(raw: string): void {
    let message: { type?: unknown };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    switch (message?.type) {
      case 'start':
        this.start().catch(() => this.fail('unavailable'));
        break;
      case 'stop':
        this.requestStop('stop');
        break;
      case 'cancel':
        this.close('cancel');
        break;
    }
  }

  handleBinary(chunk: Buffer): void {
    if (this.current === 'opening') {
      if (this.pendingAudio.length < MAX_PENDING_CHUNKS) this.pendingAudio.push(chunk);
      return;
    }
    if (this.current !== 'streaming' || !this.engineSession) return;
    this.engineSession.write(chunk);
    this.armIdleTimer();
  }

  handleClose(): void {
    this.close('disconnect');
  }

  private async start(): Promise<void> {
    if (this.current !== 'awaiting_start') return;
    clearTimeout(this.startTimer);
    this.phase = 'opening';
    this.startedAt = Date.now();

    let session: EngineSession;
    try {
      session = await this.deps.engine.open({
        onEvent: (event) => this.onEngineEvent(event),
        onDone: () => this.onEngineDone(),
        onError: (error) => this.fail(error.code),
      });
    } catch (error) {
      this.fail(error instanceof SpeechEngineError ? error.code : 'unavailable');
      return;
    }

    if ((this.current as Phase) !== 'opening') {
      session.abort();
      return;
    }
    this.engineSession = session;
    this.phase = 'streaming';
    this.deps.transport.send({ type: 'ready' });
    for (const chunk of this.pendingAudio.splice(0)) session.write(chunk);
    this.armIdleTimer();
    this.maxTimer = setTimeout(() => this.requestStop('max_duration'), this.limits.maxDurationMs);
    if (this.stopRequested) this.requestStop(this.stopRequested);
  }

  private requestStop(reason: StopReason): void {
    if (this.current === 'opening') {
      this.stopRequested = reason;
      return;
    }
    if (this.current !== 'streaming' || !this.engineSession) return;
    this.phase = 'finishing';
    this.finishReason = reason;
    clearTimeout(this.idleTimer);
    clearTimeout(this.maxTimer);
    this.finishTimer = setTimeout(() => this.sendDone(true), this.limits.finishTimeoutMs);
    this.engineSession.end();
  }

  private onEngineEvent(event: EngineEvent): void {
    if (this.current !== 'streaming' && this.current !== 'finishing') return;
    if (event.type === 'final') {
      this.finals[event.segment] = event.text;
      this.currentPartial = '';
    } else {
      this.currentPartial = event.text;
    }
    this.deps.transport.send(event);
  }

  private onEngineDone(): void {
    if (this.current === 'finishing') this.sendDone(false);
    else if (this.current === 'streaming') this.fail('unavailable');
  }

  // fallback 为 true 时是收尾超时：把当前这一段的中间结果也算进全文
  private sendDone(fallback: boolean): void {
    if (this.current !== 'finishing') return;
    const text = this.finals.join('') + (fallback ? this.currentPartial : '');
    this.deps.transport.send({ type: 'done', text, reason: this.finishReason });
    this.close('done');
  }

  private fail(code: 'busy' | 'idle_timeout' | 'unavailable'): void {
    if (this.current === 'closed') return;
    this.deps.transport.send({ type: 'error', code });
    this.close(code);
  }

  private armIdleTimer(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.fail('idle_timeout'), this.limits.idleAudioTimeoutMs);
  }

  private close(outcome: string): void {
    if (this.current === 'closed') return;
    this.phase = 'closed';
    clearTimeout(this.startTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.maxTimer);
    clearTimeout(this.finishTimer);
    this.engineSession?.abort();
    this.pendingAudio = [];
    this.deps.transport.close();
    this.deps.onClosed({ durationMs: this.startedAt ? Date.now() - this.startedAt : 0, outcome });
  }
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/voice/voice-session.spec.ts`
Expected: PASS（18 个测试）。若「60 秒」那条失败，检查 `maxTimer` 的起点是 `ready` 之后（测试里在 `started()` 的 `await flush()` 之后开始计时）。

- [ ] **Step 6: 构建和 lint**

Run: `cd backend && npm run build && npm run lint`
Expected: 无错误。若 `npm run build` 报 TS2367（类型没有重叠），说明 `start()` 里还有哪处 `this.current` 比较被收窄了，同样用 `(this.current as Phase)` 还原。

- [ ] **Step 7: 提交**

```bash
git add backend/src/voice/voice-session.ts backend/src/voice/voice-session.spec.ts backend/src/voice/testing
git commit -m "后端：新增语音会话状态机，处理 start、stop、cancel 和各类超时与上限"
```

---

### Task 2.2: VoiceAuth、VoiceGateway、VoiceModule

**Files:**
- Create: `backend/src/voice/voice-auth.ts`
- Create: `backend/src/voice/voice.gateway.ts`
- Create: `backend/src/voice/voice.module.ts`
- Modify: `backend/src/app.module.ts`
- Test: `backend/src/voice/voice-auth.spec.ts`
- Test: `backend/src/voice/voice.gateway.spec.ts`

**Interfaces:**
- Consumes（Task 2.1）：`VoiceSession`、`ServerMessage`、`FakeEngine`；（Task 1.1）：`SpeechEngine`、`AwsTranscribeEngine`。
- Produces：

```ts
// voice-auth.ts
@Injectable() export class VoiceAuth {
  constructor(jwt: JwtService, config: ConfigService, users: Repository<User>);
  authenticate(authorization: string | undefined): Promise<string | null>; // 返回用户 id；令牌缺失、无效、过期或会话已被撤销返回 null
}
// voice.gateway.ts
export const VOICE_PATH = '/api/voice/transcribe';
@Injectable() export class VoiceGateway implements OnApplicationBootstrap, OnApplicationShutdown {
  constructor(adapterHost: HttpAdapterHost, auth: VoiceAuth, engine: SpeechEngine);
}
```

- [ ] **Step 1: 写 VoiceAuth 的失败测试**

创建 `backend/src/voice/voice-auth.spec.ts`：

```ts
import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { VoiceAuth } from './voice-auth';

const SECRET = 'test-secret';
const jwt = new JwtService({ secret: SECRET });
const config = new ConfigService({ jwt: { secret: SECRET } });

type FakeUser = { id: string; email: string | null; status: number; passwordUpdatedAt: Date | null };
const activeUser: FakeUser = { id: 'u1', email: 'a@b.c', status: 1, passwordUpdatedAt: null };

function authWith(users: Record<string, FakeUser>) {
  const repo = { findOne: vi.fn(async ({ where }: { where: { id: string } }) => users[where.id] ?? null) };
  return new VoiceAuth(jwt, config, repo as never);
}
const bearer = (token: string) => `Bearer ${token}`;

describe('VoiceAuth.authenticate', () => {
  it('有效令牌返回用户 id', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await authWith({ u1: activeUser }).authenticate(bearer(token))).toBe('u1');
  });

  it('缺少请求头、前缀不对、令牌是乱码：返回 null', async () => {
    const auth = authWith({ u1: activeUser });
    expect(await auth.authenticate(undefined)).toBeNull();
    expect(await auth.authenticate('Basic abc')).toBeNull();
    expect(await auth.authenticate('Bearer not-a-jwt')).toBeNull();
  });

  it('令牌过期或用别的密钥签发：返回 null', async () => {
    const auth = authWith({ u1: activeUser });
    expect(await auth.authenticate(bearer(jwt.sign({ sub: 'u1' }, { expiresIn: '-10s' })))).toBeNull();
    const forged = new JwtService({ secret: 'other' }).sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await auth.authenticate(bearer(forged))).toBeNull();
  });

  it('用户不存在、被停用、没有邮箱：返回 null', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    expect(await authWith({}).authenticate(bearer(token))).toBeNull();
    expect(await authWith({ u1: { ...activeUser, status: 0 } }).authenticate(bearer(token))).toBeNull();
    expect(await authWith({ u1: { ...activeUser, email: null } }).authenticate(bearer(token))).toBeNull();
  });

  it('令牌签发在最近一次改密之前：会话已被撤销，返回 null', async () => {
    const token = jwt.sign({ sub: 'u1' }, { expiresIn: '1h' });
    const changedLater = { ...activeUser, passwordUpdatedAt: new Date(Date.now() + 60_000) };
    expect(await authWith({ u1: changedLater }).authenticate(bearer(token))).toBeNull();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/voice/voice-auth.spec.ts`
Expected: FAIL，找不到 `./voice-auth`。

- [ ] **Step 3: 实现 VoiceAuth**

创建 `backend/src/voice/voice-auth.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isSessionRevoked } from '../auth/session.util';
import { User } from '../users/entities/user.entity';

// 规则与 JwtAuthGuard 一致：令牌有效、用户存在、会话没有被撤销。
// WebSocket 握手不经过 Nest 的守卫，所以在这里单独做一遍。
@Injectable()
export class VoiceAuth {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  async authenticate(authorization: string | undefined): Promise<string | null> {
    if (!authorization?.startsWith('Bearer ')) return null;
    try {
      const secret = this.config.get<string>('jwt.secret', 'default-secret');
      const payload = this.jwt.verify(authorization.slice(7), { secret }) as { sub: string; iat?: number };
      const user = await this.users.findOne({ where: { id: payload.sub } });
      if (!user || isSessionRevoked(user, payload.iat)) return null;
      return user.id;
    } catch {
      return null;
    }
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd backend && npx vitest run src/voice/voice-auth.spec.ts`
Expected: PASS（5 个测试）。

- [ ] **Step 5: 写网关的失败集成测试**

创建 `backend/src/voice/voice.gateway.spec.ts`：

```ts
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { AddressInfo } from 'net';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WebSocket } from 'ws';
import { SpeechEngine } from './speech-engine';
import { FakeEngine } from './testing/fake-engine';
import { VoiceAuth } from './voice-auth';
import { VOICE_PATH, VoiceGateway } from './voice.gateway';

class TestClient {
  readonly messages: any[] = [];
  closed = false;

  private constructor(private readonly ws: WebSocket) {}

  static async connect(url: string, token?: string): Promise<TestClient> {
    const ws = new WebSocket(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const client = new TestClient(ws);
    ws.on('message', (data, isBinary) => {
      if (!isBinary) client.messages.push(JSON.parse(data.toString()));
    });
    ws.on('close', () => (client.closed = true));
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
      ws.once('unexpected-response', (req, res) => {
        req.destroy();
        reject(Object.assign(new Error('握手被拒绝'), { statusCode: res.statusCode }));
      });
    });
    return client;
  }

  send(message: unknown) {
    this.ws.send(JSON.stringify(message));
  }
  sendAudio(chunk: Buffer) {
    this.ws.send(chunk, { binary: true });
  }
  close() {
    this.ws.close();
  }
  async waitFor(type: string) {
    await vi.waitFor(() => expect(this.messages.some((m) => m.type === type)).toBe(true));
    return this.messages.find((m) => m.type === type);
  }
}

describe('VoiceGateway', () => {
  let app: INestApplication;
  let url: string;
  const engine = new FakeEngine();
  const auth = {
    authenticate: vi.fn(async (header: string | undefined) =>
      header === 'Bearer good-a' ? 'user-a' : header === 'Bearer good-b' ? 'user-b' : null,
    ),
  };

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [VoiceGateway, { provide: VoiceAuth, useValue: auth }, { provide: SpeechEngine, useValue: engine }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `ws://127.0.0.1:${port}${VOICE_PATH}`;
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    engine.sessions = [];
    engine.callbacksList = [];
    engine.openError = null;
    engine.openGate = null;
    engine.openCount = 0;
  });

  it('没带令牌：HTTP 401，连接不建立', async () => {
    await expect(TestClient.connect(url)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('令牌无效：HTTP 401', async () => {
    await expect(TestClient.connect(url, 'bad')).rejects.toMatchObject({ statusCode: 401 });
  });

  it('其他路径的升级请求被直接断开', async () => {
    await expect(TestClient.connect(url.replace(VOICE_PATH, '/api/other'), 'good-a')).rejects.toBeDefined();
  });

  it('一次完整识别：ready、音频、partial、final、stop、done，然后连接关闭', async () => {
    const client = await TestClient.connect(url, 'good-a');
    client.send({ type: 'start' });
    await client.waitFor('ready');

    client.sendAudio(Buffer.from([1, 2, 3, 4]));
    await vi.waitFor(() => expect(engine.sessions[0].written).toHaveLength(1));

    engine.callbacksList[0].onEvent({ type: 'partial', segment: 0, text: '明天' });
    await client.waitFor('partial');
    engine.callbacksList[0].onEvent({ type: 'final', segment: 0, text: '明天开会。' });
    await client.waitFor('final');

    client.send({ type: 'stop' });
    await vi.waitFor(() => expect(engine.sessions[0].ended).toBe(true));
    engine.callbacksList[0].onDone();
    expect(await client.waitFor('done')).toEqual({ type: 'done', text: '明天开会。', reason: 'stop' });
    await vi.waitFor(() => expect(client.closed).toBe(true));
  });

  it('cancel：终止引擎，连接关闭，没有收到 partial、final、done', async () => {
    const client = await TestClient.connect(url, 'good-a');
    client.send({ type: 'start' });
    await client.waitFor('ready');
    client.send({ type: 'cancel' });
    await vi.waitFor(() => expect(engine.sessions[0].aborted).toBe(true));
    await vi.waitFor(() => expect(client.closed).toBe(true));
    expect(client.messages.map((m) => m.type)).toEqual(['ready']);
  });

  it('同一用户同时发起第二路：新连接收到 busy 并被关闭，原有的那一路不受影响', async () => {
    const first = await TestClient.connect(url, 'good-a');
    first.send({ type: 'start' });
    await first.waitFor('ready');

    const second = await TestClient.connect(url, 'good-a');
    expect(await second.waitFor('error')).toEqual({ type: 'error', code: 'busy' });
    await vi.waitFor(() => expect(second.closed).toBe(true));
    expect(engine.openCount).toBe(1);

    first.send({ type: 'stop' });
    await vi.waitFor(() => expect(engine.sessions[0].ended).toBe(true));
    first.close();
    // 必须等服务端处理完断开、释放这个用户的名额，否则会影响后面的用例
    await vi.waitFor(() => expect(engine.sessions[0].aborted).toBe(true));
  });

  it('不同用户可以同时识别', async () => {
    const a = await TestClient.connect(url, 'good-a');
    const b = await TestClient.connect(url, 'good-b');
    a.send({ type: 'start' });
    b.send({ type: 'start' });
    await a.waitFor('ready');
    await b.waitFor('ready');
    expect(engine.openCount).toBe(2);
    a.close();
    b.close();
    await vi.waitFor(() => expect(engine.sessions.every((s) => s.aborted)).toBe(true));
  });

  it('客户端断开后释放名额：同一用户可以再开一路', async () => {
    const first = await TestClient.connect(url, 'good-a');
    first.send({ type: 'start' });
    await first.waitFor('ready');
    first.close();
    await vi.waitFor(() => expect(engine.sessions[0].aborted).toBe(true));

    const again = await TestClient.connect(url, 'good-a');
    again.send({ type: 'start' });
    await again.waitFor('ready');
    again.close();
    await vi.waitFor(() => expect(engine.sessions[1].aborted).toBe(true));
  });

  it('开引擎失败：客户端收到 unavailable', async () => {
    const { SpeechEngineError } = await import('./speech-engine');
    engine.openError = new SpeechEngineError('unavailable');
    const client = await TestClient.connect(url, 'good-b');
    client.send({ type: 'start' });
    expect(await client.waitFor('error')).toEqual({ type: 'error', code: 'unavailable' });
    await vi.waitFor(() => expect(client.closed).toBe(true));
  });
});
```

- [ ] **Step 6: 运行，确认失败**

Run: `cd backend && npx vitest run src/voice/voice.gateway.spec.ts`
Expected: FAIL，找不到 `./voice.gateway`。

- [ ] **Step 7: 实现网关**

创建 `backend/src/voice/voice.gateway.ts`：

```ts
import { IncomingMessage, Server } from 'http';
import { Duplex } from 'stream';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { RawData, WebSocket, WebSocketServer } from 'ws';
import { SpeechEngine } from './speech-engine';
import { VoiceAuth } from './voice-auth';
import { VoiceSession } from './voice-session';

export const VOICE_PATH = '/api/voice/transcribe';

// 单个文本帧或音频帧都远小于这个值（100 毫秒音频 3200 字节）
const MAX_PAYLOAD_BYTES = 64 * 1024;

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

// 直接挂在 HTTP 服务的升级事件上：鉴权要在握手前完成并以 HTTP 401 拒绝，
// 协议里还混用二进制帧和 JSON 文本帧，用不上 Nest 适配器默认的 {event, data} 格式。
@Injectable()
export class VoiceGateway implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(VoiceGateway.name);
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  private readonly activeUsers = new Set<string>();
  private server: Server | undefined;
  private readonly upgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void this.onUpgrade(req, socket, head);
  };

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly auth: VoiceAuth,
    private readonly engine: SpeechEngine,
  ) {}

  onApplicationBootstrap(): void {
    this.server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    this.server.on('upgrade', this.upgradeHandler);
  }

  onApplicationShutdown(): void {
    this.server?.off('upgrade', this.upgradeHandler);
    for (const client of this.wss.clients) client.terminate();
    this.wss.close();
  }

  private async onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => undefined);
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== VOICE_PATH) {
      socket.destroy();
      return;
    }
    const userId = await this.auth.authenticate(req.headers.authorization);
    if (!userId) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, userId));
  }

  private onConnection(ws: WebSocket, userId: string): void {
    if (this.activeUsers.has(userId)) {
      ws.send(JSON.stringify({ type: 'error', code: 'busy' }));
      ws.close();
      return;
    }
    this.activeUsers.add(userId);
    this.logger.log(`语音识别开始 user=${userId}`);

    const session = new VoiceSession({
      engine: this.engine,
      transport: {
        send: (message) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
        },
        close: () => {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
        },
      },
      onClosed: ({ durationMs, outcome }) => {
        this.activeUsers.delete(userId);
        this.logger.log(`语音识别结束 user=${userId} outcome=${outcome} durationMs=${durationMs}`);
      },
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) session.handleBinary(toBuffer(data));
      else session.handleText(data.toString());
    });
    ws.on('close', () => session.handleClose());
    ws.on('error', () => session.handleClose());
  }
}
```

- [ ] **Step 8: 运行网关测试，确认通过**

Run: `cd backend && npx vitest run src/voice/voice.gateway.spec.ts`
Expected: PASS（9 个测试）。若「同一用户第二路」失败，检查 `onConnection` 里 busy 分支没有把用户加进 `activeUsers`，也没有创建会话。

- [ ] **Step 9: 写模块并注册**

创建 `backend/src/voice/voice.module.ts`：

```ts
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { User } from '../users/entities/user.entity';
import { AwsTranscribeEngine } from './aws-transcribe.engine';
import { SpeechEngine } from './speech-engine';
import { VoiceAuth } from './voice-auth';
import { VoiceGateway } from './voice.gateway';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([User])],
  providers: [
    VoiceAuth,
    VoiceGateway,
    {
      provide: SpeechEngine,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new AwsTranscribeEngine(config),
    },
  ],
})
export class VoiceModule {}
```

在 `backend/src/app.module.ts` 里：

- 在 `import { FeedbackModule } from './feedback/feedback.module';` 下面加一行 `import { VoiceModule } from './voice/voice.module';`
- 在 `imports` 数组里 `FeedbackModule,` 下面加一行 `VoiceModule,`

- [ ] **Step 10: 全量验证**

Run: `cd backend && npx vitest run src/voice && npm test && npm run build && npm run lint`
Expected: 全部通过。注意：连数据库的测试在没有数据库时会自动跳过，不算失败；`startup-without-zeromq.spec.ts` 等启动类测试仍然通过说明新模块没有破坏应用启动（`AwsTranscribeEngine` 构造时不需要凭证）。

- [ ] **Step 11: 提交**

```bash
git add backend/src/voice backend/src/app.module.ts
git commit -m "后端：新增语音转写 WebSocket 接口，握手鉴权、每用户同时一路"
```

---

## 3. 云端权限与部署文档

### Task 3.1: 任务角色加 Transcribe 权限，更新部署和配置文档

**这是 PR-A**，单独先发。原因：CI 的角色故意没有 IAM 写权限（`deploy/README.md`「CI 用的凭证」一节），改了 `deploy/cfn/app.yaml` 里的角色，合并后自动部署会在更新应用栈时 AccessDenied，需要你用本机管理员凭证手动运行 `deploy/release.sh`（Task 8.4 写了完整顺序）。把它和后端代码拆开，就不会出现「新后端已上线、权限还没有」的窗口。

**Files:**
- Modify: `deploy/cfn/app.yaml`（`TaskRole` 的 `Policies`）
- Modify: `deploy/README.md`（`## 支付（支付宝）` 之前新增一节）
- Modify: `docs/configuration.md`（`aws_ses` 那一行之后）
- Modify: `backend/SETUP.md`（配置表里 `aws_ses` 那一行之后）

**Interfaces:**
- Consumes: 无。
- Produces: 任务角色有 `transcribe:StartStreamTranscription`（Task 8.4 检查）；配置项 `aws_transcribe.region`、`aws_transcribe.partial_results_stability`（Task 1.1 已定义）的文档。

- [ ] **Step 1: 加策略**

在 `deploy/cfn/app.yaml` 里，把 `TaskRole` 的最后一条策略（`invoke-feedback-sync`）结尾的这一行：

```yaml
                Resource: !Sub 'arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:${ProjectName}-error-triage'
```

替换为（原行保留，后面追加新策略，缩进与上面的 `- PolicyName` 对齐）：

```yaml
                Resource: !Sub 'arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:${ProjectName}-error-triage'
        - PolicyName: stream-transcribe
          PolicyDocument:
            Version: '2012-10-17'
            Statement:
              - Effect: Allow
                Action: transcribe:StartStreamTranscription
                Resource: '*'
```

- [ ] **Step 2: 校验模板仍然是合法的 YAML，且策略在位**

```bash
python3 - <<'EOF'
import yaml
class Loader(yaml.SafeLoader):
    pass
Loader.add_multi_constructor('!', lambda loader, suffix, node: None)
template = yaml.load(open('deploy/cfn/app.yaml', encoding='utf-8'), Loader=Loader)
names = [p['PolicyName'] for p in template['Resources']['TaskRole']['Properties']['Policies']]
print(names)
assert names == ['send-verification-email', 'invoke-feedback-sync', 'stream-transcribe'], names
print('ok')
EOF
```

Expected: 打印三条策略名，最后一行 `ok`。

- [ ] **Step 3: 跑部署脚本的离线测试**

Run: `bash deploy/tests/run.sh`
Expected: 最后一行「全部通过」。

- [ ] **Step 4: 写部署文档**

在 `deploy/README.md` 里，`## 支付（支付宝）` 这一行前面插入：

```markdown
## 语音识别（Amazon Transcribe）

- 聊天页「按住说话」的识别由后端转给 Amazon Transcribe 流式识别（普通话，新加坡区域 `ap-southeast-1`），音频只在内存中转发，不落盘。
- 权限：应用栈任务角色 `TaskRole` 有一条 `stream-transcribe` 策略（`transcribe:StartStreamTranscription`）。改任务角色需要 IAM 写权限，CI 的角色故意没有，所以带这条策略的变更合并后，自动部署会因 AccessDenied 失败；要用本机管理员凭证运行 `deploy/release.sh` 更新应用栈（本机没有在运行的 Docker 时 `release.sh` 的前置检查会退出，见上文「CI 用的凭证」一节关于 `release.sh` 的说明）。
- 配置：可选的 `aws_transcribe.region`（默认 `ap-southeast-1`）和 `aws_transcribe.partial_results_stability`（`low`、`medium`、`high`，写 `off` 关闭，默认 `medium`），不写也能工作。
- 费用：流式按秒计费，新加坡区 0.01 美元/分钟（AWS 公开价目表）；新账号前 12 个月每月 60 分钟免费。默认同时 25 路流，超出时用户会看到「语音服务繁忙」，可在 Service Quotas 里申请调高。

```

在 `docs/configuration.md` 里，`aws_ses.region`、`aws_ses.from_address` 那一行下面加一行：

```markdown
| `aws_transcribe.region`、`aws_transcribe.partial_results_stability` | 可不写 | 可不写 | 语音输入的流式识别。区域默认 `ap-southeast-1`；稳定化可选 `low`/`medium`/`high`/`off`，默认 `medium`。凭证走 AWS 默认凭证链，需要 `transcribe:StartStreamTranscription` 权限 |
```

在 `backend/SETUP.md` 里，配置表中 `aws_ses.region` / `aws_ses.from_address` 那一行下面加一行：

```markdown
| `aws_transcribe.region` / `aws_transcribe.partial_results_stability` | 可选，语音输入用；默认区域 `ap-southeast-1`。本地调试语音要有 AWS 凭证（例如 `AWS_PROFILE=xxx npm run start:dev`）和 `transcribe:StartStreamTranscription` 权限 |
```

- [ ] **Step 5: 提交**

```bash
git add deploy/cfn/app.yaml deploy/README.md docs/configuration.md backend/SETUP.md
git commit -m "云端：任务角色加 Transcribe 流式识别权限，补语音识别的部署和配置说明"
```

---

## 4. 隐私政策

### Task 4.1: 隐私政策加语音信息，升级版本号

**这条是 PR-B 的一部分。** 升版本号会让所有已登录用户下次导航被强制跳到重新确认页（`legal/consent` 规格的既有行为）。措辞最终由你把关，Task 8.4 里还要核实 AWS 的数据使用条款，可能还要改一次。

**Files:**
- Modify: `backend/src/legal/seeds/privacy.html`
- Modify: `backend/src/legal/legal.seed.ts`（`LEGAL_CURRENT_VERSION`）
- Test: `backend/src/legal/privacy-voice.spec.ts`

**Interfaces:**
- Consumes: `LEGAL_CURRENT_VERSION`（`legal.seed.ts` 已有，现值 `'2026-12-03'`）。
- Produces: 无。

- [ ] **Step 1: 写失败的测试**

创建 `backend/src/legal/privacy-voice.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { LEGAL_CURRENT_VERSION } from './legal.seed';

const privacy = fs.readFileSync(path.join(__dirname, 'seeds', 'privacy.html'), 'utf8');

describe('隐私政策里的语音内容', () => {
  it('版本号已经升到语音功能之后（日期字符串可以直接比较）', () => {
    expect(LEGAL_CURRENT_VERSION >= '2026-12-19').toBe(true);
  });

  it('收集信息一条写明语音信息，并且不保存录音', () => {
    expect(privacy).toContain('（七）语音信息');
    expect(privacy).toContain('我们不保存录音');
  });

  it('使用目的里有把语音转写为文字', () => {
    expect(privacy).toContain('将您按住说话的语音转写为文字');
  });

  it('出境说明里列出语音音频', () => {
    expect(privacy).toContain('语音音频（仅实时转发，不保存）');
  });

  it('委托处理表格里有 Amazon Transcribe 一行', () => {
    expect(privacy).toMatch(/<tr><td>[^<]*Amazon Transcribe[^<]*<\/td>/);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/legal/privacy-voice.spec.ts`
Expected: FAIL（版本号是 `2026-12-03`，正文也还没有语音内容）。

- [ ] **Step 3: 改隐私政策**

在 `backend/src/legal/seeds/privacy.html` 里做五处修改（`old` 是现有文字，需要整段原样匹配；`new` 是替换后的内容）：

1. 第二条第（一）项：
   - old：`实现日历写入提醒。</p>`
   - new：`实现日历写入提醒、将您按住说话的语音转写为文字。</p>`
2. 第一条在（六）年龄信息之后新增（七）：
   - old：`我们仅收集您选择的年龄档位，不收集您的出生日期。</strong></p>`
   - new：
     ```html
     我们仅收集您选择的年龄档位，不收集您的出生日期。</strong></p>
     <p><strong>（七）语音信息：您使用按住说话输入时，我们会在您按住期间采集麦克风音频，经加密连接实时发送至我们的服务器，并转交亚马逊云科技的 Amazon Transcribe 服务转为文字。音频仅在内存中实时转发，我们不保存录音，也不会在日志中记录识别出的文字；识别结果只显示在您的输入框中，您点击发送后才作为聊天内容保存。您可以随时在系统设置中关闭麦克风权限。</strong></p>
     ```
3. 第三条第（五）项出境说明的处理目的：
   - old：`处理目的：承载本软件后端服务、发送验证码邮件；`
   - new：`处理目的：承载本软件后端服务、发送验证码邮件、将您按住说话的语音实时转为文字；`
4. 同一项的涉及的个人信息：
   - old：`订单与交易记录、操作日志。您可通过本政策第五条`
   - new：`订单与交易记录、操作日志、语音音频（仅实时转发，不保存）。您可通过本政策第五条`
5. 第四条第（二）项委托处理表格，在支付宝那一行之前加一行：
   - old：`<tr><td>支付宝（支付宝（中国）网络技术有限公司）</td>`
   - new：
     ```html
     <tr><td>亚马逊云科技（Amazon Web Services，Amazon Transcribe 语音转写服务）</td><td>将您按住说话时的语音实时转写为文字</td><td>音频经我们的服务器实时转发至其位于新加坡的服务处理，识别出的文字返回给您；我们不保存音频</td><td>您按住说话时的语音音频</td></tr>
     <tr><td>支付宝（支付宝（中国）网络技术有限公司）</td>
     ```

- [ ] **Step 4: 升版本号**

在 `backend/src/legal/legal.seed.ts` 里，把

```ts
export const LEGAL_CURRENT_VERSION = '2026-12-03';
```

改为

```ts
export const LEGAL_CURRENT_VERSION = '2026-12-19';
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/legal`
Expected: `privacy-voice.spec.ts` 全部 PASS；`legal.seed.spec.ts` 在有数据库时 PASS，没有数据库时被跳过。

- [ ] **Step 6: 提交**

```bash
git add backend/src/legal
git commit -m "隐私政策：补充语音信息的收集、出境和委托处理说明，并升级版本号"
```

---

## 5. 前端：语音核心逻辑

### Task 5.1: 依赖、协议消息和连接地址

**Files:**
- Modify: `frontend/pubspec.yaml`（先只增加依赖；`speech_to_text` 到 Task 6.2 才删）
- Create: `frontend/lib/services/voice/voice_protocol.dart`
- Test: `frontend/test/voice_protocol_test.dart`

**Interfaces:**
- Consumes: 无。
- Produces（后面的前端任务依赖）：

```dart
const voiceStartFrame = '{"type":"start"}';
const voiceStopFrame = '{"type":"stop"}';
const voiceCancelFrame = '{"type":"cancel"}';
Uri voiceSocketUri(String apiBaseUrl);
sealed class VoiceServerMessage { static VoiceServerMessage? parse(String raw); }
class VoiceReady extends VoiceServerMessage {}
class VoicePartial extends VoiceServerMessage { VoicePartial(int segment, String text) }
class VoiceFinal   extends VoiceServerMessage { VoiceFinal(int segment, String text) }
class VoiceDone    extends VoiceServerMessage { VoiceDone(String text, String reason) }  // reason: 'stop' | 'max_duration'
class VoiceError   extends VoiceServerMessage { VoiceError(String code) }               // code: 'busy' | 'idle_timeout' | 'unavailable'
```

- [ ] **Step 1: 加依赖**

在 `frontend/pubspec.yaml` 里，`speech_to_text: ^7.0.0` 那一行后面加：

```yaml

  # 语音输入：麦克风 PCM 流 + 与后端的 WebSocket 连接
  record: ^7.2.0
  web_socket_channel: ^3.0.3
```

Run: `cd frontend && flutter pub get`
Expected: 成功，`pubspec.lock` 多了 `record` 和 `web_socket_channel`。若提示 SDK 版本冲突，把错误贴出来：`record` 7.2.0 要求 Dart ^3.12，而锁文件里已有依赖要求 Dart >=3.13，理论上不会冲突。

- [ ] **Step 2: 写失败的测试**

创建 `frontend/test/voice_protocol_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';

void main() {
  group('voiceSocketUri', () {
    test('https 换成 wss，路径接在 /api 后面', () {
      expect(
        voiceSocketUri('https://mysecretary.curryxu.com/api').toString(),
        'wss://mysecretary.curryxu.com/api/voice/transcribe',
      );
    });

    test('http 换成 ws，保留端口', () {
      expect(voiceSocketUri('http://localhost:3000/api').toString(), 'ws://localhost:3000/api/voice/transcribe');
    });

    test('地址末尾有斜杠也一样', () {
      expect(voiceSocketUri('http://localhost:3000/api/').toString(), 'ws://localhost:3000/api/voice/transcribe');
    });
  });

  group('VoiceServerMessage.parse', () {
    test('ready', () {
      expect(VoiceServerMessage.parse('{"type":"ready"}'), isA<VoiceReady>());
    });

    test('partial 和 final 带段号和文字', () {
      final partial = VoiceServerMessage.parse('{"type":"partial","segment":1,"text":"明天"}') as VoicePartial;
      expect(partial.segment, 1);
      expect(partial.text, '明天');
      final fin = VoiceServerMessage.parse('{"type":"final","segment":0,"text":"你好。"}') as VoiceFinal;
      expect(fin.segment, 0);
      expect(fin.text, '你好。');
    });

    test('done 带全文和原因', () {
      final done = VoiceServerMessage.parse('{"type":"done","text":"全文。","reason":"max_duration"}') as VoiceDone;
      expect(done.text, '全文。');
      expect(done.reason, 'max_duration');
    });

    test('error 带错误码', () {
      final error = VoiceServerMessage.parse('{"type":"error","code":"busy"}') as VoiceError;
      expect(error.code, 'busy');
    });

    test('未知类型、不是 JSON、字段类型不对都返回 null', () {
      expect(VoiceServerMessage.parse('{"type":"whatever"}'), isNull);
      expect(VoiceServerMessage.parse('not json'), isNull);
      expect(VoiceServerMessage.parse('[1,2]'), isNull);
      expect(VoiceServerMessage.parse('{"type":"partial","segment":"x","text":1}'), isNull);
    });
  });

  test('客户端文本帧', () {
    expect(voiceStartFrame, '{"type":"start"}');
    expect(voiceStopFrame, '{"type":"stop"}');
    expect(voiceCancelFrame, '{"type":"cancel"}');
  });
}
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd frontend && flutter test test/voice_protocol_test.dart`
Expected: FAIL，找不到 `voice_protocol.dart`。

- [ ] **Step 4: 实现**

创建 `frontend/lib/services/voice/voice_protocol.dart`：

```dart
import 'dart:convert';

const voiceStartFrame = '{"type":"start"}';
const voiceStopFrame = '{"type":"stop"}';
const voiceCancelFrame = '{"type":"cancel"}';

// apiBaseUrl 形如 https://host/api；换成 wss://host/api/voice/transcribe
Uri voiceSocketUri(String apiBaseUrl) {
  final trimmed = apiBaseUrl.endsWith('/') ? apiBaseUrl.substring(0, apiBaseUrl.length - 1) : apiBaseUrl;
  final base = Uri.parse(trimmed);
  return base.replace(
    scheme: base.scheme == 'https' ? 'wss' : 'ws',
    path: '${base.path}/voice/transcribe',
  );
}

sealed class VoiceServerMessage {
  const VoiceServerMessage();

  // 不认识或格式不对的消息返回 null，调用方直接忽略
  static VoiceServerMessage? parse(String raw) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return null;
      switch (decoded['type']) {
        case 'ready':
          return const VoiceReady();
        case 'partial':
          return VoicePartial(decoded['segment'] as int, decoded['text'] as String);
        case 'final':
          return VoiceFinal(decoded['segment'] as int, decoded['text'] as String);
        case 'done':
          return VoiceDone(decoded['text'] as String, decoded['reason'] as String);
        case 'error':
          return VoiceError(decoded['code'] as String);
      }
    } catch (_) {
      // 格式不对，按未知消息处理
    }
    return null;
  }
}

class VoiceReady extends VoiceServerMessage {
  const VoiceReady();
}

class VoicePartial extends VoiceServerMessage {
  const VoicePartial(this.segment, this.text);
  final int segment;
  final String text;
}

class VoiceFinal extends VoiceServerMessage {
  const VoiceFinal(this.segment, this.text);
  final int segment;
  final String text;
}

class VoiceDone extends VoiceServerMessage {
  const VoiceDone(this.text, this.reason);
  final String text;
  final String reason;
}

class VoiceError extends VoiceServerMessage {
  const VoiceError(this.code);
  final String code;
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd frontend && flutter test test/voice_protocol_test.dart`
Expected: PASS（9 个测试）。

- [ ] **Step 6: 提交**

```bash
git add frontend/pubspec.yaml frontend/pubspec.lock frontend/lib/services/voice/voice_protocol.dart frontend/test/voice_protocol_test.dart
git commit -m "前端：新增语音转写的协议消息解析和连接地址换算，并引入 record 和 web_socket_channel"
```

---

### Task 5.2: 文字拼接和音频分块

**Files:**
- Create: `frontend/lib/services/voice/transcript_assembler.dart`
- Create: `frontend/lib/services/voice/pcm_chunker.dart`
- Test: `frontend/test/transcript_assembler_test.dart`
- Test: `frontend/test/pcm_chunker_test.dart`

**Interfaces:**
- Consumes: 无。
- Produces：

```dart
class TranscriptAssembler {
  void onPartial(int segment, String text);
  void onFinal(int segment, String text);
  String get text;       // 全部定稿段（按段号）+ 当前一段的中间结果
  String get finalText;  // 只含定稿段
  bool get isEmpty;
}
class PcmChunker {
  PcmChunker({int chunkBytes = 3200});
  List<Uint8List> add(Uint8List data);  // 返回凑满的整块
  Uint8List? flush();                    // 剩下的零头（丢掉不成对的最后一个字节），没有则 null
}
```

- [ ] **Step 1: 写失败的测试**

创建 `frontend/test/transcript_assembler_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/transcript_assembler.dart';

void main() {
  test('同一段的中间结果替换上一条，不是追加', () {
    final a = TranscriptAssembler();
    a.onPartial(0, '明');
    a.onPartial(0, '明天');
    expect(a.text, '明天');
  });

  test('定稿之后新一段的中间结果接在后面', () {
    final a = TranscriptAssembler();
    a.onFinal(0, '明天开会。');
    a.onPartial(1, '带');
    expect(a.text, '明天开会。带');
    expect(a.finalText, '明天开会。');
  });

  test('已定稿的段不会被迟到的中间结果覆盖', () {
    final a = TranscriptAssembler();
    a.onFinal(0, '你好。');
    a.onPartial(0, '旧的');
    expect(a.text, '你好。');
  });

  test('定稿乱序到达时按段号排序', () {
    final a = TranscriptAssembler();
    a.onFinal(1, '再见。');
    a.onFinal(0, '你好。');
    expect(a.finalText, '你好。再见。');
  });

  test('没有任何内容时为空', () {
    expect(TranscriptAssembler().isEmpty, isTrue);
    final a = TranscriptAssembler()..onPartial(0, '嗯');
    expect(a.isEmpty, isFalse);
  });
}
```

创建 `frontend/test/pcm_chunker_test.dart`：

```dart
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/pcm_chunker.dart';

Uint8List bytes(int length, {int start = 0}) => Uint8List.fromList(List.generate(length, (i) => (start + i) % 256));

void main() {
  test('不足一块先攒着，凑满才吐出整块', () {
    final chunker = PcmChunker();
    expect(chunker.add(bytes(1000)), isEmpty);
    final out = chunker.add(bytes(2200, start: 1000));
    expect(out, hasLength(1));
    expect(out.single.length, 3200);
  });

  test('一次给很多：吐出多块，零头留着，内容和顺序不变', () {
    final chunker = PcmChunker();
    final out = chunker.add(bytes(7000));
    expect(out.map((c) => c.length), [3200, 3200]);
    expect(out[0].first, 0);
    expect(out[1].first, 3200 % 256);
    expect(chunker.flush()!.length, 600);
  });

  test('flush 丢掉不成对的最后一个字节（每个采样 2 字节）', () {
    final chunker = PcmChunker();
    chunker.add(bytes(3));
    expect(chunker.flush()!.length, 2);
  });

  test('没有剩余时 flush 返回 null，flush 之后再 flush 也是 null', () {
    final chunker = PcmChunker();
    expect(chunker.flush(), isNull);
    chunker.add(bytes(4));
    chunker.flush();
    expect(chunker.flush(), isNull);
  });

  test('可以自定义块大小', () {
    final chunker = PcmChunker(chunkBytes: 4);
    expect(chunker.add(bytes(10)).map((c) => c.length), [4, 4]);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/transcript_assembler_test.dart test/pcm_chunker_test.dart`
Expected: FAIL，找不到两个被测文件。

- [ ] **Step 3: 实现**

创建 `frontend/lib/services/voice/transcript_assembler.dart`：

```dart
// 把服务端按「段」推来的结果拼成输入框里的文字：已定稿的段按段号排序，再接上当前这一段的中间结果。
class TranscriptAssembler {
  final Map<int, String> _finals = {};
  int? _partialSegment;
  String _partialText = '';

  void onPartial(int segment, String text) {
    if (_finals.containsKey(segment)) return;
    _partialSegment = segment;
    _partialText = text;
  }

  void onFinal(int segment, String text) {
    _finals[segment] = text;
    if (_partialSegment == segment) {
      _partialSegment = null;
      _partialText = '';
    }
  }

  String get finalText {
    final segments = _finals.keys.toList()..sort();
    return segments.map((segment) => _finals[segment]!).join();
  }

  String get text => finalText + _partialText;

  bool get isEmpty => text.isEmpty;
}
```

创建 `frontend/lib/services/voice/pcm_chunker.dart`：

```dart
import 'dart:typed_data';

// 麦克风每次给多少字节取决于平台；AWS 要求每块 50 到 200 毫秒，这里统一凑成 100 毫秒（16kHz、16 位、单声道 = 3200 字节）。
class PcmChunker {
  PcmChunker({this.chunkBytes = 3200});

  final int chunkBytes;
  final BytesBuilder _pending = BytesBuilder();

  List<Uint8List> add(Uint8List data) {
    _pending.add(data);
    final all = _pending.takeBytes();
    final chunks = <Uint8List>[];
    var offset = 0;
    while (all.length - offset >= chunkBytes) {
      chunks.add(Uint8List.sublistView(all, offset, offset + chunkBytes));
      offset += chunkBytes;
    }
    if (offset < all.length) _pending.add(Uint8List.sublistView(all, offset));
    return chunks;
  }

  // 每个采样 2 字节，零头里不成对的最后一个字节没有意义，丢掉
  Uint8List? flush() {
    final rest = _pending.takeBytes();
    final even = rest.length - (rest.length % 2);
    if (even == 0) return null;
    return Uint8List.sublistView(rest, 0, even);
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd frontend && flutter test test/transcript_assembler_test.dart test/pcm_chunker_test.dart`
Expected: PASS（10 个测试）。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/services/voice/transcript_assembler.dart frontend/lib/services/voice/pcm_chunker.dart frontend/test/transcript_assembler_test.dart frontend/test/pcm_chunker_test.dart
git commit -m "前端：新增语音识别文字的拼接和 PCM 音频分块"
```

---

### Task 5.3: 令牌来源、WebSocket 连接器和麦克风采集

**Files:**
- Modify: `frontend/lib/services/api_service.dart`（`hasValidToken` 之前）
- Create: `frontend/lib/services/voice/voice_tokens.dart`
- Create: `frontend/lib/services/voice/voice_connection.dart`
- Create: `frontend/lib/services/voice/audio_capture.dart`
- Test: `frontend/test/voice_tokens_test.dart`
- Test: `frontend/test/voice_connector_test.dart`

**Interfaces:**
- Consumes（Task 5.1）：`VoiceServerMessage`、`voiceStartFrame`、`voiceStopFrame`、`voiceCancelFrame`。
- Produces：

```dart
// voice_tokens.dart
abstract class VoiceTokens { Future<String?> accessToken(); Future<bool> refresh(); }
class ApiVoiceTokens implements VoiceTokens {}
// voice_connection.dart
class VoiceHandshakeRejected implements Exception {}   // 服务端回了非 101（如 401）
class VoiceNetworkFailure implements Exception {}      // 连不上、超时
abstract class VoiceConnection {
  Stream<VoiceServerMessage> get messages;   // 连接关闭时流结束
  void sendStart(); void sendAudio(Uint8List chunk); void sendStop(); void sendCancel();
  Future<void> close();
}
abstract class VoiceConnector { Future<VoiceConnection> connect(String accessToken); }
class WebSocketVoiceConnector implements VoiceConnector { const WebSocketVoiceConnector(Uri uri); }
// audio_capture.dart
abstract class AudioCapture {
  Future<bool> ensurePermission();
  Future<Stream<Uint8List>> start();     // 16kHz、单声道、16 位小端 PCM
  Future<void> stop();
  Future<void> dispose();
}
class RecordAudioCapture implements AudioCapture {}
```

- [ ] **Step 1: 写令牌的失败测试**

创建 `frontend/test/voice_tokens_test.dart`：

```dart
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/services/voice/voice_tokens.dart';

class _RefreshAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    return ResponseBody.fromString(
      jsonEncode({'accessToken': 'new-access', 'refreshToken': 'new-refresh'}),
      200,
      headers: {Headers.contentTypeHeader: ['application/json']},
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'old-access', 'refresh_token': 'old-refresh'});
    ApiService().init(httpClientAdapter: _RefreshAdapter());
  });

  test('读到本地保存的访问令牌', () async {
    expect(await ApiVoiceTokens().accessToken(), 'old-access');
  });

  test('刷新成功后，再读到的是新的访问令牌', () async {
    final tokens = ApiVoiceTokens();
    expect(await tokens.refresh(), isTrue);
    expect(await tokens.accessToken(), 'new-access');
  });

  test('没有刷新令牌时刷新返回 false', () async {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'old-access'});
    expect(await ApiVoiceTokens().refresh(), isFalse);
  });
}
```

- [ ] **Step 2: 写连接器的失败测试（用本进程起的真实 WebSocket 服务端）**

创建 `frontend/test/voice_connector_test.dart`：

```dart
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/voice_connection.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';

Future<void> waitUntil(bool Function() condition) async {
  final deadline = DateTime.now().add(const Duration(seconds: 3));
  while (!condition()) {
    if (DateTime.now().isAfter(deadline)) fail('等待条件超时');
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
}

// 只接受 Authorization: Bearer good 的服务端；其余一律 401
Future<HttpServer> startServer(void Function(WebSocket socket) onSocket) async {
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
  server.listen((request) async {
    if (request.headers.value('authorization') != 'Bearer good') {
      request.response.statusCode = HttpStatus.unauthorized;
      await request.response.close();
      return;
    }
    onSocket(await WebSocketTransformer.upgrade(request));
  });
  return server;
}

Uri uriOf(HttpServer server) => Uri.parse('ws://127.0.0.1:${server.port}/api/voice/transcribe');

void main() {
  test('带着令牌握手成功，收发文本帧和二进制帧', () async {
    final received = <Object>[];
    final server = await startServer((socket) {
      socket.listen((data) {
        received.add(data as Object);
        if (data is String && data == voiceStartFrame) socket.add('{"type":"ready"}');
        if (data is List<int>) socket.add('{"type":"partial","segment":0,"text":"收到${data.length}字节"}');
      });
    });
    addTearDown(() => server.close(force: true));

    final connection = await WebSocketVoiceConnector(uriOf(server)).connect('good');
    final messages = <VoiceServerMessage>[];
    connection.messages.listen(messages.add);

    connection.sendStart();
    await waitUntil(() => messages.isNotEmpty);
    expect(messages.first, isA<VoiceReady>());

    connection.sendAudio(Uint8List(3200));
    await waitUntil(() => messages.length == 2);
    final partial = messages[1] as VoicePartial;
    expect(partial.text, '收到3200字节');

    connection.sendStop();
    connection.sendCancel();
    await waitUntil(() => received.length == 4);
    expect(received[0], voiceStartFrame);
    expect(received[2], voiceStopFrame);
    expect(received[3], voiceCancelFrame);
    await connection.close();
  });

  test('令牌不对：握手被服务端以 401 拒绝，抛出 VoiceHandshakeRejected', () async {
    final server = await startServer((_) {});
    addTearDown(() => server.close(force: true));
    expect(WebSocketVoiceConnector(uriOf(server)).connect('bad'), throwsA(isA<VoiceHandshakeRejected>()));
  });

  test('服务端不在：抛出 VoiceNetworkFailure，而不是握手被拒', () async {
    final server = await startServer((_) {});
    final uri = uriOf(server);
    await server.close(force: true);
    expect(WebSocketVoiceConnector(uri).connect('good'), throwsA(isA<VoiceNetworkFailure>()));
  });

  test('服务端关闭连接后，消息流结束', () async {
    final server = await startServer((socket) => socket.close());
    addTearDown(() => server.close(force: true));
    final connection = await WebSocketVoiceConnector(uriOf(server)).connect('good');
    await connection.messages.toList().timeout(const Duration(seconds: 3));
  });
}
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd frontend && flutter test test/voice_tokens_test.dart test/voice_connector_test.dart`
Expected: FAIL，找不到 `voice_tokens.dart`、`voice_connection.dart`，且 `ApiService` 没有对应方法。

- [ ] **Step 4: 给 ApiService 加两个方法**

在 `frontend/lib/services/api_service.dart` 里，`Future<bool> hasValidToken() async {` 之前加：

```dart
  // 语音转写走 WebSocket，不经过 dio 的拦截器，需要自己取令牌、自己刷新
  Future<String?> readAccessToken() => _storage.read(key: 'access_token');

  Future<bool> refreshAccessToken() => _refreshToken();

```

- [ ] **Step 5: 实现令牌适配**

创建 `frontend/lib/services/voice/voice_tokens.dart`：

```dart
import '../api_service.dart';

abstract class VoiceTokens {
  Future<String?> accessToken();
  // 刷新成功返回 true；失败（含网络不通）返回 false
  Future<bool> refresh();
}

class ApiVoiceTokens implements VoiceTokens {
  @override
  Future<String?> accessToken() => ApiService().readAccessToken();

  @override
  Future<bool> refresh() => ApiService().refreshAccessToken();
}
```

- [ ] **Step 6: 实现连接和连接器**

创建 `frontend/lib/services/voice/voice_connection.dart`：

```dart
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'voice_protocol.dart';

// 服务端回了非 101 的响应（例如令牌过期的 401）
class VoiceHandshakeRejected implements Exception {
  const VoiceHandshakeRejected([this.detail = '']);
  final String detail;
  @override
  String toString() => 'VoiceHandshakeRejected($detail)';
}

// 连不上服务端、超时、证书错误等
class VoiceNetworkFailure implements Exception {
  const VoiceNetworkFailure([this.detail = '']);
  final String detail;
  @override
  String toString() => 'VoiceNetworkFailure($detail)';
}

abstract class VoiceConnection {
  // 连接关闭时流结束
  Stream<VoiceServerMessage> get messages;
  void sendStart();
  void sendAudio(Uint8List chunk);
  void sendStop();
  void sendCancel();
  Future<void> close();
}

abstract class VoiceConnector {
  Future<VoiceConnection> connect(String accessToken);
}

class WebSocketVoiceConnector implements VoiceConnector {
  const WebSocketVoiceConnector(this.uri);

  final Uri uri;

  @override
  Future<VoiceConnection> connect(String accessToken) async {
    final channel = IOWebSocketChannel.connect(
      uri,
      headers: {'Authorization': 'Bearer $accessToken'},
      connectTimeout: const Duration(seconds: 10),
    );
    try {
      await channel.ready;
    } on WebSocketChannelException catch (e) {
      final inner = e.inner;
      if (inner is WebSocketException) throw VoiceHandshakeRejected(inner.message);
      throw VoiceNetworkFailure('$inner');
    } catch (e) {
      throw VoiceNetworkFailure('$e');
    }
    return _WebSocketVoiceConnection(channel);
  }
}

class _WebSocketVoiceConnection implements VoiceConnection {
  _WebSocketVoiceConnection(this._channel)
      : messages = _channel.stream.map(_parse).where((m) => m != null).cast<VoiceServerMessage>();

  final WebSocketChannel _channel;

  @override
  final Stream<VoiceServerMessage> messages;

  static VoiceServerMessage? _parse(dynamic event) => event is String ? VoiceServerMessage.parse(event) : null;

  @override
  void sendStart() => _channel.sink.add(voiceStartFrame);

  @override
  void sendAudio(Uint8List chunk) => _channel.sink.add(chunk);

  @override
  void sendStop() => _channel.sink.add(voiceStopFrame);

  @override
  void sendCancel() => _channel.sink.add(voiceCancelFrame);

  @override
  Future<void> close() async {
    try {
      await _channel.sink.close().timeout(const Duration(seconds: 2));
    } catch (_) {
      // 对方已经断开或关闭超时，不影响后续流程
    }
  }
}
```

- [ ] **Step 7: 实现麦克风采集**

创建 `frontend/lib/services/voice/audio_capture.dart`：

```dart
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
```

- [ ] **Step 8: 运行，确认通过，并检查编译**

Run: `cd frontend && flutter test test/voice_tokens_test.dart test/voice_connector_test.dart && flutter analyze lib/services`
Expected: 测试 PASS（7 个）；`flutter analyze` 没有新增问题。

如果「令牌不对」那条失败（抛出的不是 `VoiceHandshakeRejected`），说明 `web_socket_channel` 把 401 包装成了别的异常：在 `connect()` 里临时打印 `e.runtimeType` 和 `e.inner.runtimeType`，把 `inner` 是 `WebSocketException` 的判断改成实际类型，再重跑。这条测试存在的目的就是在这里发现它。如果 `record` 的 `startStream`、`hasPermission` 签名对不上，以 `flutter analyze` 的报错和 `record` 7.2.0 的 API 文档为准修正。

- [ ] **Step 9: 提交**

```bash
git add frontend/lib/services/api_service.dart frontend/lib/services/voice frontend/test/voice_tokens_test.dart frontend/test/voice_connector_test.dart
git commit -m "前端：新增语音转写的令牌来源、WebSocket 连接器和麦克风采集"
```

---

### Task 5.4: VoiceInputController

**Files:**
- Create: `frontend/lib/services/voice/voice_input_controller.dart`
- Test: `frontend/test/voice_input_controller_test.dart`

**Interfaces:**
- Consumes（Task 5.1 到 5.3）：`VoiceServerMessage` 及其子类、`TranscriptAssembler`、`PcmChunker`、`VoiceTokens`、`VoiceConnector`、`VoiceConnection`、`VoiceHandshakeRejected`、`VoiceNetworkFailure`、`AudioCapture`。
- Produces（Task 6.1 和 6.2 依赖）：

```dart
const voiceMsgPermission, voiceMsgBusy, voiceMsgIdle, voiceMsgUnavailable, voiceMsgEmpty, voiceMsgLimit; // 六条文案
enum VoicePhase { idle, recording, finishing }
class VoiceInputState { final VoicePhase phase; final String text; final int seconds; final bool cancelArmed; }
sealed class VoiceOutcome {}
class VoiceCommitted extends VoiceOutcome { final String text; final bool hitLimit; }
class VoiceEmpty extends VoiceOutcome {}
class VoiceCancelled extends VoiceOutcome {}
class VoiceFailed extends VoiceOutcome { final String message; }
class VoiceInputController {
  VoiceInputController({required AudioCapture capture, required VoiceConnector connector, required VoiceTokens tokens,
                        Duration releaseWait = const Duration(seconds: 3), Duration maxDuration = const Duration(seconds: 60)});
  final ValueNotifier<VoiceInputState> state;
  Stream<VoiceOutcome> get outcomes;     // 广播流，每次录音结束恰好发一个
  Future<void> begin();                  // 按下
  Future<void> end();                    // 抬起；取消态下等同 cancel
  Future<void> cancel();
  void setCancelArmed(bool armed);
  void dispose();
}
```

- [ ] **Step 1: 写失败的测试**

创建 `frontend/test/voice_input_controller_test.dart`：

```dart
import 'dart:async';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/voice/audio_capture.dart';
import 'package:mysecretary/services/voice/voice_connection.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/services/voice/voice_protocol.dart';
import 'package:mysecretary/services/voice/voice_tokens.dart';

class FakeCapture implements AudioCapture {
  bool permission = true;
  bool started = false;
  int stopCount = 0;
  StreamController<Uint8List>? controller;

  @override
  Future<bool> ensurePermission() async => permission;
  @override
  Future<Stream<Uint8List>> start() async {
    started = true;
    controller = StreamController<Uint8List>();
    return controller!.stream;
  }

  @override
  Future<void> stop() async => stopCount++;
  @override
  Future<void> dispose() async {}

  void push(int bytes) => controller!.add(Uint8List(bytes));
}

class FakeConnection implements VoiceConnection {
  final StreamController<VoiceServerMessage> _incoming = StreamController<VoiceServerMessage>();
  final List<String> sent = [];
  final List<Uint8List> audio = [];
  bool closed = false;

  @override
  Stream<VoiceServerMessage> get messages => _incoming.stream;
  @override
  void sendStart() => sent.add('start');
  @override
  void sendAudio(Uint8List chunk) => audio.add(chunk);
  @override
  void sendStop() => sent.add('stop');
  @override
  void sendCancel() => sent.add('cancel');
  @override
  Future<void> close() async {
    closed = true;
    if (!_incoming.isClosed) await _incoming.close();
  }

  void serverSends(VoiceServerMessage message) => _incoming.add(message);
  void serverCloses() => _incoming.close();
}

class FakeConnector implements VoiceConnector {
  final List<FakeConnection> connections = [];
  final List<String> tokensUsed = [];
  final List<Object> failures = [];

  @override
  Future<VoiceConnection> connect(String accessToken) async {
    tokensUsed.add(accessToken);
    if (failures.isNotEmpty) throw failures.removeAt(0);
    final connection = FakeConnection();
    connections.add(connection);
    return connection;
  }
}

class FakeTokens implements VoiceTokens {
  String? token = 'tok-1';
  bool refreshOk = true;
  int refreshCount = 0;

  @override
  Future<String?> accessToken() async => token;
  @override
  Future<bool> refresh() async {
    refreshCount++;
    if (refreshOk) token = 'tok-2';
    return refreshOk;
  }
}

class Harness {
  Harness({Duration releaseWait = const Duration(milliseconds: 200), Duration maxDuration = const Duration(seconds: 60)}) {
    controller = VoiceInputController(
      capture: capture,
      connector: connector,
      tokens: tokens,
      releaseWait: releaseWait,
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
    expect(h.controller.state.value.phase, VoicePhase.idle);
    expect(h.conn.closed, isTrue);
  });

  test('权限被拒绝：提示权限文案，不开始采集也不连接', () async {
    final h = Harness();
    h.capture.permission = false;
    final outcome = h.nextOutcome;
    await h.controller.begin();
    final result = await outcome as VoiceFailed;
    expect(result.message, voiceMsgPermission);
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

  test('握手被拒两次：只重试一次，然后提示不可用', () async {
    final h = Harness();
    h.connector.failures.addAll([const VoiceHandshakeRejected(), const VoiceHandshakeRejected()]);
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).message, voiceMsgUnavailable);
    expect(h.tokens.refreshCount, 1);
  });

  test('握手被拒但刷新令牌也失败：提示不可用，不重连', () async {
    final h = Harness();
    h.tokens.refreshOk = false;
    h.connector.failures.add(const VoiceHandshakeRejected());
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).message, voiceMsgUnavailable);
    expect(h.connector.tokensUsed, ['tok-1']);
  });

  test('网络不通：直接提示不可用，不刷新令牌', () async {
    final h = Harness();
    h.connector.failures.add(const VoiceNetworkFailure());
    final outcome = h.nextOutcome;
    await h.controller.begin();
    expect((await outcome as VoiceFailed).message, voiceMsgUnavailable);
    expect(h.tokens.refreshCount, 0);
  });

  test('服务端错误码对应的提示文案', () async {
    for (final entry in {'busy': voiceMsgBusy, 'idle_timeout': voiceMsgIdle, 'unavailable': voiceMsgUnavailable}.entries) {
      final h = Harness();
      await h.controller.begin();
      final outcome = h.nextOutcome;
      h.conn.serverSends(VoiceError(entry.key));
      expect((await outcome as VoiceFailed).message, entry.value, reason: entry.key);
      expect(h.controller.state.value.phase, VoicePhase.idle);
    }
  });

  test('上滑进入取消态后松开：等同取消，通知服务端并关闭连接，不提交文字', () async {
    final h = Harness();
    await h.controller.begin();
    h.conn.serverSends(const VoiceReady());
    h.conn.serverSends(const VoicePartial(0, '不要的内容'));
    await settle();
    final outcome = h.nextOutcome;
    h.controller.setCancelArmed(true);
    expect(h.controller.state.value.cancelArmed, isTrue);
    await h.controller.end();
    expect(await outcome, isA<VoiceCancelled>());
    expect(h.conn.sent, contains('cancel'));
    expect(h.conn.closed, isTrue);
    expect(h.capture.stopCount, greaterThan(0));
  });

  test('取消态可以滑回：滑回后松开按正常松开处理', () async {
    final h = Harness();
    await h.controller.begin();
    h.controller.setCancelArmed(true);
    h.controller.setCancelArmed(false);
    await h.controller.end();
    expect(h.controller.state.value.phase, VoicePhase.finishing);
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

  test('录音中连接意外断开：提示不可用', () async {
    final h = Harness();
    await h.controller.begin();
    final outcome = h.nextOutcome;
    h.conn.serverCloses();
    expect((await outcome as VoiceFailed).message, voiceMsgUnavailable);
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
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/voice_input_controller_test.dart`
Expected: FAIL，找不到 `voice_input_controller.dart`。

- [ ] **Step 3: 实现**

创建 `frontend/lib/services/voice/voice_input_controller.dart`：

```dart
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'audio_capture.dart';
import 'pcm_chunker.dart';
import 'transcript_assembler.dart';
import 'voice_connection.dart';
import 'voice_protocol.dart';
import 'voice_tokens.dart';

const voiceMsgPermission = '需要麦克风权限才能语音输入，请在系统设置中开启';
const voiceMsgBusy = '语音服务繁忙，请稍后再试或改用键盘输入';
const voiceMsgIdle = '没听到声音，请再说一次';
const voiceMsgUnavailable = '语音识别暂时不可用，请改用键盘输入';
const voiceMsgEmpty = '没听清，请再说一次';
const voiceMsgLimit = '已达到 60 秒上限';

enum VoicePhase { idle, recording, finishing }

@immutable
class VoiceInputState {
  const VoiceInputState({this.phase = VoicePhase.idle, this.text = '', this.seconds = 0, this.cancelArmed = false});

  final VoicePhase phase;
  final String text;
  final int seconds;
  final bool cancelArmed;

  VoiceInputState copyWith({VoicePhase? phase, String? text, int? seconds, bool? cancelArmed}) => VoiceInputState(
        phase: phase ?? this.phase,
        text: text ?? this.text,
        seconds: seconds ?? this.seconds,
        cancelArmed: cancelArmed ?? this.cancelArmed,
      );
}

sealed class VoiceOutcome {
  const VoiceOutcome();
}

class VoiceCommitted extends VoiceOutcome {
  const VoiceCommitted(this.text, {this.hitLimit = false});
  final String text;
  final bool hitLimit;
}

class VoiceEmpty extends VoiceOutcome {
  const VoiceEmpty();
}

class VoiceCancelled extends VoiceOutcome {
  const VoiceCancelled();
}

class VoiceFailed extends VoiceOutcome {
  const VoiceFailed(this.message);
  final String message;
}

// 一次「按住说话」的全过程。不依赖界面：按下 begin、抬起 end、取消 cancel；
// 过程中的文字通过 state 暴露，结束时通过 outcomes 发出恰好一个结果。
class VoiceInputController {
  VoiceInputController({
    required this.capture,
    required this.connector,
    required this.tokens,
    this.releaseWait = const Duration(seconds: 3),
    this.maxDuration = const Duration(seconds: 60),
  });

  final AudioCapture capture;
  final VoiceConnector connector;
  final VoiceTokens tokens;
  final Duration releaseWait;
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

    final granted = await capture.ensurePermission();
    if (gen != _generation) return;
    if (!granted) {
      _finish(gen, const VoiceFailed(voiceMsgPermission));
      return;
    }

    final Stream<Uint8List> audio;
    try {
      audio = await capture.start();
    } catch (_) {
      _finish(gen, const VoiceFailed(voiceMsgUnavailable));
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
      _finish(gen, const VoiceFailed(voiceMsgUnavailable));
      return;
    }
    _connection = connection;
    _messageSub = connection.messages.listen(
      (message) => _onMessage(gen, message),
      onDone: () => _onConnectionClosed(gen),
      onError: (_) => _onConnectionClosed(gen),
    );
    connection.sendStart();
  }

  Future<void> end() => _release(hitLimit: false);

  Future<void> cancel() async {
    if (state.value.phase == VoicePhase.idle) return;
    _connection?.sendCancel();
    _finish(_generation, const VoiceCancelled());
  }

  void setCancelArmed(bool armed) {
    if (state.value.phase != VoicePhase.recording || state.value.cancelArmed == armed) return;
    state.value = state.value.copyWith(cancelArmed: armed);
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
    // 还没开始采集就松手，或者在取消态下松手：都按取消处理
    if (_audioSub == null || (state.value.cancelArmed && !hitLimit)) {
      await cancel();
      return;
    }
    final gen = _generation;
    _hitLimit = hitLimit;
    _tick?.cancel();
    _maxTimer?.cancel();
    state.value = state.value.copyWith(phase: VoicePhase.finishing, cancelArmed: false);
    await _audioSub?.cancel();
    _audioSub = null;
    await _safeStop();
    if (gen != _generation) return;
    final rest = _chunker.flush();
    if (rest != null) _sendOrBuffer(rest);
    _released = true;
    if (_ready) _sendStop();
    _releaseTimer = Timer(releaseWait, () => _commitCurrent(gen));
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
        if (_released) _sendStop();
      case VoicePartial(:final segment, :final text):
        _assembler.onPartial(segment, text);
        state.value = state.value.copyWith(text: _assembler.text);
      case VoiceFinal(:final segment, :final text):
        _assembler.onFinal(segment, text);
        state.value = state.value.copyWith(text: _assembler.text);
      case VoiceDone(:final text, :final reason):
        _finish(
          gen,
          text.isEmpty ? const VoiceEmpty() : VoiceCommitted(text, hitLimit: _hitLimit || reason == 'max_duration'),
        );
      case VoiceError(:final code):
        _finish(gen, VoiceFailed(_messageForError(code)));
    }
  }

  void _onConnectionClosed(int gen) {
    if (gen != _generation) return;
    if (state.value.phase == VoicePhase.finishing) {
      _commitCurrent(gen);
    } else {
      _finish(gen, const VoiceFailed(voiceMsgUnavailable));
    }
  }

  void _commitCurrent(int gen) {
    if (gen != _generation || state.value.phase != VoicePhase.finishing) return;
    final text = _assembler.text;
    _finish(gen, text.isEmpty ? const VoiceEmpty() : VoiceCommitted(text, hitLimit: _hitLimit));
  }

  String _messageForError(String code) => switch (code) {
        'busy' => voiceMsgBusy,
        'idle_timeout' => voiceMsgIdle,
        _ => voiceMsgUnavailable,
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
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd frontend && flutter test test/voice_input_controller_test.dart`
Expected: PASS（20 个测试）。常见问题：
- 「服务端错误码对应的提示文案」里每轮新建 `Harness`，`nextOutcome` 要在 `serverSends` 之前取（代码里已是这个顺序）；
- 「最终结果为空」里 `nextOutcome` 在 `end()` 之后取，是因为 `end()` 不会产生结果，只有 `serverSends(VoiceDone)` 才会。

- [ ] **Step 5: 分析和提交**

Run: `cd frontend && flutter analyze lib/services/voice`
Expected: 没有问题。

```bash
git add frontend/lib/services/voice/voice_input_controller.dart frontend/test/voice_input_controller_test.dart
git commit -m "前端：新增按住说话的状态机，覆盖松开兜底、取消、上限、令牌刷新和错误提示"
```

---

## 6. 前端：界面与清理

### Task 6.1: 麦克风按钮和状态条

**Files:**
- Create: `frontend/lib/pages/chat/widgets/voice_mic_button.dart`
- Create: `frontend/lib/pages/chat/widgets/voice_status_line.dart`
- Test: `frontend/test/voice_mic_button_test.dart`
- Test: `frontend/test/voice_status_line_test.dart`

**Interfaces:**
- Consumes（Task 5.4）：`VoiceInputState`、`VoicePhase`。
- Produces（Task 6.2 依赖）：

```dart
class VoiceMicButton extends StatefulWidget {
  const VoiceMicButton({super.key, required bool recording, required bool cancelArmed, required bool disabled,
    required VoidCallback onStart, required VoidCallback onEnd, required VoidCallback onCancel,
    required ValueChanged<bool> onCancelArmedChanged, double cancelThreshold = 80});
}
class VoiceStatusLine extends StatelessWidget { const VoiceStatusLine({super.key, required VoiceInputState state}); }
```

- [ ] **Step 1: 写按钮的失败测试**

创建 `frontend/test/voice_mic_button_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_mic_button.dart';
import 'package:mysecretary/theme/app_theme.dart';

class _Probe {
  int starts = 0;
  int ends = 0;
  int cancels = 0;
  final armedChanges = <bool>[];
}

Widget host(_Probe probe, {bool disabled = false, bool recording = false, bool armed = false}) => MaterialApp(
      theme: AppTheme.light,
      home: Scaffold(
        body: Center(
          child: VoiceMicButton(
            recording: recording,
            cancelArmed: armed,
            disabled: disabled,
            onStart: () => probe.starts++,
            onEnd: () => probe.ends++,
            onCancel: () => probe.cancels++,
            onCancelArmedChanged: probe.armedChanges.add,
          ),
        ),
      ),
    );

void main() {
  testWidgets('按下触发 onStart，抬起触发 onEnd', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    expect(probe.starts, 1);
    expect(probe.ends, 0);
    await gesture.up();
    expect(probe.ends, 1);
    expect(probe.cancels, 0);
  });

  testWidgets('上滑超过 80 像素进入取消态，滑回阈值以内退出取消态', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -90));
    expect(probe.armedChanges, [true]);
    await gesture.moveBy(const Offset(0, 30));
    expect(probe.armedChanges, [true, false]);
    await gesture.up();
  });

  testWidgets('上滑不到 80 像素不算取消态', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -60));
    expect(probe.armedChanges, isEmpty);
    await gesture.up();
  });

  testWidgets('手指横向滑出按钮不触发取消态，也不触发结束', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(200, 0));
    expect(probe.armedChanges, isEmpty);
    expect(probe.ends, 0);
    expect(probe.cancels, 0);
    await gesture.up();
    expect(probe.ends, 1);
  });

  testWidgets('系统取消了这次触摸（如弹出权限框）触发 onCancel，不触发 onEnd', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.cancel();
    expect(probe.cancels, 1);
    expect(probe.ends, 0);
  });

  testWidgets('置灰时不响应任何触摸', (tester) async {
    final probe = _Probe();
    await tester.pumpWidget(host(probe, disabled: true));
    final gesture = await tester.startGesture(tester.getCenter(find.byType(VoiceMicButton)));
    await gesture.moveBy(const Offset(0, -90));
    await gesture.up();
    expect(probe.starts, 0);
    expect(probe.ends, 0);
    expect(probe.armedChanges, isEmpty);
  });

  testWidgets('录音中显示实心麦克风图标，空闲时显示空心', (tester) async {
    await tester.pumpWidget(host(_Probe()));
    expect(find.byIcon(Icons.mic_none), findsOneWidget);
    await tester.pumpWidget(host(_Probe(), recording: true));
    expect(find.byIcon(Icons.mic), findsOneWidget);
  });
}
```

创建 `frontend/test/voice_status_line_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/chat/widgets/voice_status_line.dart';
import 'package:mysecretary/services/voice/voice_input_controller.dart';
import 'package:mysecretary/theme/app_theme.dart';

Widget host(VoiceInputState state) => MaterialApp(
      theme: AppTheme.light,
      home: Scaffold(body: VoiceStatusLine(state: state)),
    );

void main() {
  testWidgets('空闲时什么都不显示', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState()));
    expect(find.byType(Text), findsNothing);
  });

  testWidgets('录音中显示提示和已录秒数', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.recording, seconds: 12)));
    expect(find.text('松开完成，上滑取消 · 12s'), findsOneWidget);
  });

  testWidgets('取消态显示「松开取消」', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.recording, cancelArmed: true)));
    expect(find.text('松开取消'), findsOneWidget);
  });

  testWidgets('整理结果时显示「正在整理…」', (tester) async {
    await tester.pumpWidget(host(const VoiceInputState(phase: VoicePhase.finishing)));
    expect(find.text('正在整理…'), findsOneWidget);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/voice_mic_button_test.dart test/voice_status_line_test.dart`
Expected: FAIL，找不到两个组件文件。

- [ ] **Step 3: 实现按钮**

创建 `frontend/lib/pages/chat/widgets/voice_mic_button.dart`：

```dart
import 'package:flutter/material.dart';
import '../../../theme/app_theme.dart';

// 按住说话的麦克风按钮：按下开始、抬起结束；手指上滑超过阈值进入「松开取消」。
// 用 Listener 而不是手势识别器：要在手指移出按钮之后继续收到移动事件。
class VoiceMicButton extends StatefulWidget {
  const VoiceMicButton({
    super.key,
    required this.recording,
    required this.cancelArmed,
    required this.disabled,
    required this.onStart,
    required this.onEnd,
    required this.onCancel,
    required this.onCancelArmedChanged,
    this.cancelThreshold = 80,
  });

  final bool recording;
  final bool cancelArmed;
  final bool disabled;
  final VoidCallback onStart;
  final VoidCallback onEnd;
  final VoidCallback onCancel;
  final ValueChanged<bool> onCancelArmedChanged;
  final double cancelThreshold;

  @override
  State<VoiceMicButton> createState() => _VoiceMicButtonState();
}

class _VoiceMicButtonState extends State<VoiceMicButton> {
  Offset? _downPosition;
  bool _armed = false;

  void _handleDown(PointerDownEvent event) {
    _downPosition = event.position;
    _armed = false;
    widget.onStart();
  }

  void _handleMove(PointerMoveEvent event) {
    final down = _downPosition;
    if (down == null) return;
    final armed = down.dy - event.position.dy > widget.cancelThreshold;
    if (armed == _armed) return;
    _armed = armed;
    widget.onCancelArmedChanged(armed);
  }

  void _handleUp() {
    _downPosition = null;
    _armed = false;
    widget.onEnd();
  }

  void _handleCancel() {
    _downPosition = null;
    _armed = false;
    widget.onCancel();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final background = widget.cancelArmed ? c.danger : (widget.recording ? c.primary : Colors.transparent);
    final foreground = widget.disabled ? c.disabled : (widget.recording ? c.onPrimary : c.textSecondary);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: widget.disabled ? null : _handleDown,
      onPointerMove: widget.disabled ? null : _handleMove,
      onPointerUp: widget.disabled ? null : (_) => _handleUp(),
      onPointerCancel: widget.disabled ? null : (_) => _handleCancel(),
      child: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(shape: BoxShape.circle, color: background),
        child: Icon(widget.recording ? Icons.mic : Icons.mic_none, color: foreground),
      ),
    );
  }
}
```

- [ ] **Step 4: 实现状态条**

创建 `frontend/lib/pages/chat/widgets/voice_status_line.dart`：

```dart
import 'package:flutter/material.dart';
import '../../../services/voice/voice_input_controller.dart';
import '../../../theme/app_theme.dart';

class VoiceStatusLine extends StatelessWidget {
  const VoiceStatusLine({super.key, required this.state});

  final VoiceInputState state;

  @override
  Widget build(BuildContext context) {
    if (state.phase == VoicePhase.idle) return const SizedBox.shrink();
    final c = context.colors;
    final label = switch (state.phase) {
      VoicePhase.finishing => '正在整理…',
      _ when state.cancelArmed => '松开取消',
      _ => '松开完成，上滑取消 · ${state.seconds}s',
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(label, style: AppText.caption.copyWith(color: state.cancelArmed ? c.danger : c.textSecondary)),
    );
  }
}
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd frontend && flutter test test/voice_mic_button_test.dart test/voice_status_line_test.dart && flutter analyze lib/pages/chat/widgets`
Expected: 11 个测试 PASS；analyze 无问题。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib/pages/chat/widgets/voice_mic_button.dart frontend/lib/pages/chat/widgets/voice_status_line.dart frontend/test/voice_mic_button_test.dart frontend/test/voice_status_line_test.dart
git commit -m "前端：新增按住说话的麦克风按钮（上滑取消）和录音状态条"
```

---

### Task 6.2: 聊天页接入语音控制器，移除旧识别代码

聊天页没有 widget 测试，也不适合为它新建（页面一进入就要初始化朗读、拉历史、同步日历），所以这一步的验证是：分析没有新增问题、现有测试全部通过、之后在 Task 8.x 真机走一遍。语音的逻辑已经全部在 Task 5.4 的控制器里有测试。

**Files:**
- Modify: `frontend/lib/pages/chat/chat_page.dart`
- Modify: `frontend/pubspec.yaml`（删除 `speech_to_text`）

**Interfaces:**
- Consumes：Task 5.3 的 `RecordAudioCapture`、`WebSocketVoiceConnector`、`ApiVoiceTokens`；Task 5.1 的 `voiceSocketUri`；Task 5.4 的 `VoiceInputController`、`VoiceOutcome` 及子类、`VoicePhase`、`voiceMsgLimit`、`voiceMsgEmpty`；Task 6.1 的 `VoiceMicButton`、`VoiceStatusLine`。
- Produces: 无。

- [ ] **Step 1: 记录分析基线**

Run: `cd frontend && flutter analyze 2>&1 | tail -5`
Expected: 记下现有的问题数（可能为 0）。后面只要求「不比这个多」。

- [ ] **Step 2: 改导入**

在 `frontend/lib/pages/chat/chat_page.dart` 顶部：

- 删除这两行：
  ```dart
  import 'package:flutter/services.dart';
  import 'package:speech_to_text/speech_to_text.dart';
  ```
  （`flutter/services.dart` 在这个文件里只被 `MethodChannel` 用到；如果之后 `flutter analyze` 报某处还在用它，再加回来。）
- 在 `import 'widgets/message_bubble.dart';` 下面加：
  ```dart
  import '../../services/voice/audio_capture.dart';
  import '../../services/voice/voice_connection.dart';
  import '../../services/voice/voice_input_controller.dart';
  import '../../services/voice/voice_protocol.dart';
  import '../../services/voice/voice_tokens.dart';
  import 'widgets/voice_mic_button.dart';
  import 'widgets/voice_status_line.dart';
  ```

- [ ] **Step 3: 换字段**

把

```dart
  // speech_to_text（备用，部分设备可用）
  final _stt = SpeechToText();
  bool _sttAvailable = false;
  // 语音识别 channel（Android Intent / iOS SFSpeechRecognizer 均走此 channel）
  static const _speechChannel = MethodChannel('com.example.mysecretary/speech');
  // iOS 上用原生 SFSpeechRecognizer；Android 上用系统 Intent
  bool get _useNativeSpeech => Platform.isIOS;
  bool _isRecording = false;
  bool _voiceEnabled = true;
  bool _historyLoaded = false;
  bool _suppressLoadMore = false; // true when programmatically scrolling to bottom
  Timer? _recordTimer;
  int _recordSeconds = 0;
```

替换为

```dart
  final _capture = RecordAudioCapture();
  late final VoiceInputController _voice;
  StreamSubscription<VoiceOutcome>? _voiceOutcomes;
  String _voiceBase = ''; // 按下说话前输入框里已有的文字
  bool _voiceFilled = false; // 输入框里的文字是否来自语音，发送时决定 inputType
  bool _voiceEnabled = true;
  bool _historyLoaded = false;
  bool _suppressLoadMore = false; // true when programmatically scrolling to bottom
```

- [ ] **Step 4: 改 initState 和 dispose，删 `_initStt`**

`initState` 里，把

```dart
    _initTts();
    _initStt();
    chatTabSelectedNotifier.addListener(_onChatTabSelected);
```

替换为

```dart
    _initTts();
    _voice = VoiceInputController(
      capture: _capture,
      connector: WebSocketVoiceConnector(voiceSocketUri(AppConfig.apiBaseUrl)),
      tokens: ApiVoiceTokens(),
    );
    _voice.state.addListener(_onVoiceState);
    _voiceOutcomes = _voice.outcomes.listen(_onVoiceOutcome);
    _textController.addListener(() {
      if (_textController.text.isEmpty) _voiceFilled = false;
    });
    chatTabSelectedNotifier.addListener(_onChatTabSelected);
```

`dispose` 里，把

```dart
    _tts.stop();
    _stt.cancel();
    _recordTimer?.cancel();
    super.dispose();
```

替换为

```dart
    _tts.stop();
    _voice.state.removeListener(_onVoiceState);
    _voiceOutcomes?.cancel();
    _voice.dispose();
    _capture.dispose();
    super.dispose();
```

删除整个 `_initStt` 方法：

```dart
  Future<void> _initStt() async {
    _sttAvailable = await _stt.initialize(
      onError: (e) => debugPrint('STT error: $e'),
    );
    setState(() {});
  }
```

- [ ] **Step 5: 抽出朗读的音频会话设置**

把 `_initTts` 里

```dart
    if (Platform.isIOS) {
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
```

替换为

```dart
    if (Platform.isIOS) await _configureTtsAudioSession();
```

并在 `_initTts` 方法后面（`_onPageOpen` 之前）加：

```dart
  // 录音会改动 iOS 的音频会话，每次录音结束后重设一次，朗读才能继续正常发声
  Future<void> _configureTtsAudioSession() async {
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
```

- [ ] **Step 6: 发送时带上 inputType**

在 `_sendText` 里，把

```dart
    _textController.clear();
    await ref.read(chatProvider.notifier).sendMessage(text);
```

替换为

```dart
    final inputType = _voiceFilled ? 2 : 1;
    _textController.clear();
    _voiceFilled = false;
    await ref.read(chatProvider.notifier).sendMessage(text, inputType: inputType);
```

- [ ] **Step 7: 换掉旧的语音识别方法**

删除从 `  // ---- 系统语音识别 ----` 这一行开始，到 `_stopStt` 方法结束的 `}` 为止的整段（包含 `_startStt` 和 `_stopStt`，紧接着的下一个成员是 `void _toggleVoice()`），在原位置放入：

```dart
  // ---- 语音输入 ----

  void _onVoiceStart() {
    unawaited(_tts.stop());
    _voiceBase = _textController.text;
    unawaited(_voice.begin());
  }

  void _onVoiceState() {
    final voice = _voice.state.value;
    if (voice.phase != VoicePhase.idle) _setInputText(_voiceBase + voice.text);
    if (mounted) setState(() {});
  }

  void _onVoiceOutcome(VoiceOutcome outcome) {
    if (Platform.isIOS) unawaited(_configureTtsAudioSession());
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    switch (outcome) {
      case VoiceCommitted(:final text, :final hitLimit):
        _setInputText(_voiceBase + text);
        _voiceFilled = true;
        if (hitLimit) messenger.showSnackBar(const SnackBar(content: Text(voiceMsgLimit)));
      case VoiceEmpty():
        _setInputText(_voiceBase);
        messenger.showSnackBar(const SnackBar(content: Text(voiceMsgEmpty)));
      case VoiceCancelled():
        _setInputText(_voiceBase);
      case VoiceFailed(:final message):
        _setInputText(_voiceBase);
        messenger.showSnackBar(SnackBar(content: Text(message)));
    }
  }

  void _setInputText(String text) {
    _textController.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
  }

  // 切后台、来电、系统弹窗都会让应用离开前台：取消本次录音
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) unawaited(_voice.cancel());
  }
```

- [ ] **Step 8: 换输入区**

把整个 `_buildInputArea` 方法（从 `Widget _buildInputArea(ChatState state, {bool isInputDisabled = false}) {` 到它结尾的 `}`，下一个成员是 `String _todayStr()`）替换为：

```dart
  Widget _buildInputArea(ChatState state, {bool isInputDisabled = false}) {
    final c = context.colors;
    final voice = _voice.state.value;
    final recording = voice.phase != VoicePhase.idle;
    final pillBorder = OutlineInputBorder(
      borderRadius: AppRadius.full,
      borderSide: BorderSide(color: c.border),
    );
    return Container(
      padding: EdgeInsets.only(
        left: 12,
        right: 12,
        bottom: MediaQuery.of(context).viewInsets.bottom + 12,
        top: 8,
      ),
      decoration: BoxDecoration(
        color: c.background,
        border: Border(top: BorderSide(color: c.border)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          VoiceStatusLine(state: voice),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              VoiceMicButton(
                recording: voice.phase == VoicePhase.recording,
                cancelArmed: voice.cancelArmed,
                disabled: isInputDisabled,
                onStart: _onVoiceStart,
                onEnd: _voice.end,
                onCancel: _voice.cancel,
                onCancelArmedChanged: _voice.setCancelArmed,
              ),
              Expanded(
                child: TextField(
                  controller: _textController,
                  enabled: !isInputDisabled,
                  readOnly: recording,
                  maxLines: 4,
                  minLines: 1,
                  decoration: InputDecoration(
                    hintText: isInputDisabled ? '点数不足，请先充值' : '有什么想安排的…',
                    hintStyle: isInputDisabled ? AppText.body.copyWith(color: c.disabled) : null,
                    border: pillBorder,
                    enabledBorder: pillBorder,
                    disabledBorder: pillBorder,
                    focusedBorder: pillBorder.copyWith(borderSide: BorderSide(color: c.primary, width: 1.5)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    fillColor: isInputDisabled ? c.subtle : c.card,
                  ),
                  onSubmitted: isInputDisabled ? null : (_) => _sendText(),
                ),
              ),
              IconButton(
                icon: state.isStreaming
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Icon(Icons.send, color: isInputDisabled ? c.disabled : c.primary),
                onPressed: (state.isStreaming || isInputDisabled || recording) ? null : _sendText,
              ),
            ],
          ),
        ],
      ),
    );
  }
```

- [ ] **Step 9: 删依赖**

在 `frontend/pubspec.yaml` 里删除这三行（连同上面的空行）：

```yaml
  # 系统语音识别
  speech_to_text: ^7.0.0

```

Run: `cd frontend && flutter pub get`
Expected: 成功，`pubspec.lock` 里不再有 `speech_to_text`。

- [ ] **Step 10: 分析和测试**

Run: `cd frontend && flutter analyze && flutter test`
Expected: `flutter analyze` 的问题数不超过 Step 1 记录的基线；`flutter test` 全部通过。常见问题：
- 报 `Timer`、`unawaited`、`StreamSubscription` 未定义：确认文件顶部还有 `import 'dart:async';`；
- 报 `MethodChannel`/`HapticFeedback` 之类未定义：说明 `flutter/services.dart` 在别处还在用，把那行导入加回来；
- 报某个 `_recordSeconds`、`_isRecording` 未定义：说明还有旧代码没清干净，用 `grep -n "_isRecording\|_recordSeconds\|_useNativeSpeech\|_startStt\|_stopStt\|_stt\b" frontend/lib/pages/chat/chat_page.dart` 找出来删掉。

- [ ] **Step 11: 提交**

```bash
git add frontend/lib/pages/chat/chat_page.dart frontend/pubspec.yaml frontend/pubspec.lock
git commit -m "前端：聊天页改用统一的按住说话，识别文字实时进输入框，松开后留着让用户修改再发送"
```

---

### Task 6.3: 清理原生识别代码

**Files:**
- Modify: `frontend/ios/Runner/AppDelegate.swift`
- Modify: `frontend/ios/Runner/Info.plist`
- Modify: `frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt`

**Interfaces:**
- Consumes: 无。
- Produces: 原生通道 `com.example.mysecretary/speech` 仍然提供 `getTimezone`（`lib/providers/auth_provider.dart` 调用）。

- [ ] **Step 1: iOS AppDelegate**

把 `frontend/ios/Runner/AppDelegate.swift` 从文件开头到 `stopSpeechRecognition()` 方法结束（紧接着是 `// MARK: - Calendar Channel`）的全部内容，替换为：

```swift
import UIKit
import Flutter
import EventKit

@main
@objc class AppDelegate: FlutterAppDelegate {

    override func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let controller = window?.rootViewController as! FlutterViewController
        setupSpeechChannel(controller)
        setupCalendarChannel(controller)
        GeneratedPluginRegistrant.register(with: self)
        return super.application(application, didFinishLaunchingWithOptions: launchOptions)
    }

    // MARK: - Speech Channel

    // 通道名沿用 speech，现在只剩 getTimezone（登录流程取系统时区）；语音识别已改为经后端转写
    private func setupSpeechChannel(_ controller: FlutterViewController) {
        let channel = FlutterMethodChannel(
            name: "com.example.mysecretary/speech",
            binaryMessenger: controller.binaryMessenger
        )
        channel.setMethodCallHandler { call, result in
            switch call.method {
            case "getTimezone":
                result(TimeZone.current.identifier)
            default:
                result(FlutterMethodNotImplemented)
            }
        }
    }

```

文件里 `// MARK: - Calendar Channel` 及以后的内容保持不变。

- [ ] **Step 2: iOS Info.plist**

在 `frontend/ios/Runner/Info.plist` 里：

- 删除这三行：
  ```xml
  	<!-- 语音识别权限 -->
  	<key>NSSpeechRecognitionUsageDescription</key>
  	<string>需要语音识别权限，以便您通过说话来添加和管理任务</string>
  ```
- 把麦克风说明
  ```xml
  	<string>需要麦克风权限，以便录制您的语音指令</string>
  ```
  改为
  ```xml
  	<string>需要麦克风权限，以便将您按住说话的语音转成文字</string>
  ```

- [ ] **Step 3: Android MainActivity**

在 `frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt` 里：

- 删除 `import android.speech.RecognizerIntent`。
- 删除 `private val SPEECH_REQUEST = 100` 和 `private var pendingSpeechResult: MethodChannel.Result? = null` 这两行。
- 把 `// Speech channel` 开始的那一段（`MethodChannel(... SPEECH_CHANNEL)` 到它结束的 `}`，包含 `"getTimezone"` 和 `"startSpeech"` 两个分支）替换为：

```kotlin
        // 通道名沿用 speech，现在只剩 getTimezone（登录流程取系统时区）；语音识别已改为经后端转写
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SPEECH_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getTimezone" -> result.success(TimeZone.getDefault().id)
                    else -> result.notImplemented()
                }
            }
```

- 删除整个 `onActivityResult` 方法（它现在只处理 `SPEECH_REQUEST`）：

```kotlin
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == SPEECH_REQUEST) {
            ...
        }
    }
```

- 删完之后，用 `grep -n "Activity\b\|Intent\b" MainActivity.kt` 检查 `import android.app.Activity` 和 `import android.content.Intent` 是否还有别处用到；只剩 import 那一行就把它删掉。

- [ ] **Step 4: 验证没有残留**

Run: `grep -rn "SFSpeech\|startSpeech\|stopSpeech\|RecognizerIntent\|NSSpeechRecognition\|import Speech" frontend/ios frontend/android/app/src frontend/lib`
Expected: 没有输出。

Run: `grep -n "getTimezone" frontend/lib/providers/auth_provider.dart frontend/ios/Runner/AppDelegate.swift frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt`
Expected: 三个文件各有一处，说明时区通道还在。

- [ ] **Step 5: 测试和构建**

Run: `cd frontend && flutter test`
Expected: 全部通过（含登录相关测试）。

Run（有 Android 工具链时）: `cd frontend && flutter build apk --debug`
Expected: 构建成功，能编译说明 Kotlin 改动没问题。iOS 的 Swift 改动在 Task 8.2 用真机构建验证；没有 Xcode 环境时这一项留给你。

- [ ] **Step 6: 提交**

```bash
git add frontend/ios/Runner/AppDelegate.swift frontend/ios/Runner/Info.plist frontend/android/app/src/main/kotlin/com/curryxu/mysecretary/MainActivity.kt
git commit -m "前端：删掉 iOS 系统语音识别和 Android 识别 Intent，只保留取时区的原生通道"
```

---

## 7. 文档

### Task 7.1: 更新语音相关的概览文档

**Files:**
- Modify: `README.md`（第 37 行）
- Modify: `docs/architecture.md`（外部服务表、客户端表、聊天页那一段）
- Modify: `frontend/SETUP.md`（Android 权限一段、iOS 用途说明一段）

**Interfaces:**
- Consumes / Produces: 无。

- [ ] **Step 1: README.md**

把第 37 行

```markdown
- 语音：iOS 支持按住说话；Android 引导使用键盘自带的麦克风；秘书的回复可以语音朗读，随时可关。
```

替换为

```markdown
- 语音：iOS 和 Android 都支持按住说话，边说边出字，松开后文字留在输入框里，可以改完再发；识别由后端转给 Amazon Transcribe，不保存录音。秘书的回复可以语音朗读，随时可关。
```

- [ ] **Step 2: docs/architecture.md**

1. 外部服务那一行，把 `AWS SES（验证码邮件）、支付宝开放平台（`alipay-sdk`）` 改为 `AWS SES（验证码邮件）、Amazon Transcribe（语音转文字）、支付宝开放平台（`alipay-sdk`）`。
2. 客户端那一行，把 `flutter_tts / speech_to_text（语音）` 改为 `flutter_tts（朗读）、record（麦克风 PCM 流）、web_socket_channel（语音转写连接）`。
3. 在「聊天页是主界面……」那一段的后面，空一行，新增一段：

```markdown
按住说话：手机把麦克风音频（16kHz、单声道、16 位 PCM）经 WebSocket（`/api/voice/transcribe`，握手带访问令牌）发给后端，后端转给 Amazon Transcribe 流式识别（新加坡区），中间结果和定稿文字原路推回，输入框边说边出字；松开后全文留在输入框里，用户可以修改，点发送才发出文字（`inputType: 2`）。音频只在内存中转发，不落盘、不进日志；每个用户同一时刻最多一路，单次最长 60 秒。
```

- [ ] **Step 3: frontend/SETUP.md**

1. 第 54 行，把「日历权限在第一次同步时动态申请；Android 上语音输入走键盘自带的麦克风，应用本身不录音。」改为「日历权限在第一次同步时动态申请；麦克风权限 `RECORD_AUDIO` 在第一次按住说话时动态申请，语音输入由应用自己录音（行为见 `openspec/specs/voice/input`）。」
2. 第 66 行，把这一整行：

```markdown
已经写好四条用途说明：`NSSpeechRecognitionUsageDescription`（语音识别）、`NSMicrophoneUsageDescription`（麦克风）、`NSCalendarsUsageDescription` 和 `NSCalendarsFullAccessUsageDescription`（日历读写）。语音和日历的行为见 `openspec/specs/voice/input`、`openspec/specs/calendar/sync`。
```

替换为：

```markdown
已经写好三条用途说明：`NSMicrophoneUsageDescription`（麦克风，语音输入用）、`NSCalendarsUsageDescription` 和 `NSCalendarsFullAccessUsageDescription`（日历读写）。语音和日历的行为见 `openspec/specs/voice/input`、`openspec/specs/calendar/sync`。
```

- [ ] **Step 4: 验证**

Run: `grep -n "键盘自带的麦克风\|speech_to_text\|NSSpeechRecognition\|应用本身不录音" README.md docs frontend/SETUP.md backend/SETUP.md`
Expected: 没有输出。

- [ ] **Step 5: 提交**

```bash
git add README.md docs/architecture.md frontend/SETUP.md
git commit -m "文档：同步按住说话改为两端统一、经后端转写的描述"
```

---

## 8. 联调与上线（需要你操作）

这一节由你操作，代理只负责在你贴回结果后判断下一步。每一项做完，在 `tasks.md` 里勾掉对应任务。

### Task 8.1: 本机后端加真机联调

- [ ] **Step 1: 起本机后端**（用有 `transcribe:StartStreamTranscription` 权限的凭证）

```bash
cd backend && AWS_PROFILE=<你的 profile> npm run start:dev
```

- [ ] **Step 2: 手机连本机**

Android（USB）：

```bash
adb reverse tcp:3000 tcp:3000
cd frontend && flutter run --dart-define=API_BASE_URL=http://localhost:3000/api
```

iOS 真机：局域网里的 HTTP 可能被系统的明文限制拦下，用 ngrok 之类的 https 隧道更省事（项目的 dio 已经带了 ngrok 的请求头，说明以前这样联调过）：`--dart-define=API_BASE_URL=https://<隧道域名>/api`，语音会自动走 `wss`。

- [ ] **Step 3: 逐条走规格里的场景，每条写一句结果**

- 按住说「明天下午三点开会」：说话时输入框里逐步出现文字；松开后带标点的文字留在输入框，没有被发送，键盘没弹出。
- 输入框已有「帮我」，再按住说话：识别文字接在「帮我」后面。
- 说一句，停顿两秒，再说一句：停顿前的文字保留，后面的接上。
- 改几个字后发送：数据库里 `chat_messages.input_type` 是 2（`select input_type, content from chat_messages order by created_at desc limit 3;`）；之后直接打字发一条，是 1。
- 按住后手指上滑超过按钮上方约 80 像素：状态条变红、显示「松开取消」；此时松开，输入框恢复原样，什么也没发。再试上滑后滑回再松开：文字正常进入输入框。
- 按住说话超过 60 秒：自动结束，提示「已达到 60 秒上限」，文字进入输入框。
- 点数余额为 0（可用 `deploy/admin-run-sql.sh` 在测试账号上改，或换账号）：麦克风置灰。
- 同一账号用第二台设备同时按住说话：第二台提示「语音服务繁忙，请稍后再试或改用键盘输入」，第一台不受影响。
- 让访问令牌过期（把本机后端 `jwt` 的访问令牌有效期临时调短，或在手机里手动改坏本地令牌的过期时间）后按住说话：自动刷新令牌并连上，用户无感。
- 关掉本机后端后按住说话：提示「语音识别暂时不可用，请改用键盘输入」。

- [ ] **Step 4: 记录两个数字**

用后端日志的时间或手机计时，各记下三次：①按下到第一个字出现的时间；②松开到最终文字出现的时间。贴给我，用来决定要不要调 `partial_results_stability`（`medium` 改 `high` 更快但略不准）。

### Task 8.2: iOS 真机验证

- [ ] 播报中按住说话：朗读立即停止，松开后也不会继续读这条回复。
- [ ] 录完一次后再让秘书回复一条：朗读恢复正常（扬声器、有线耳机、蓝牙耳机各试一次）。
- [ ] 按住说话时来电话，或上划切到后台：录音取消，输入框恢复原样。
- [ ] 在系统设置里关掉麦克风权限后按住说话：提示「需要麦克风权限才能语音输入，请在系统设置中开启」。
- [ ] 全新安装后第一次按住说话：系统权限弹窗出现；弹窗弹出时这次录音被取消属于预期，授权后再按一次能正常识别。
- [ ] 登录后打开「我的」或设置页，确认时区仍然正确（`getTimezone` 通道没有被误删）。
- [ ] 用 Xcode 或 `flutter build ios` 编译一次，确认 Swift 改动没有问题。

### Task 8.3: Android 真机验证

华为、小米、OPPO、vivo 至少各一台，没有的写明「没测」。

- [ ] 全新安装后第一次按住说话：系统权限弹窗出现；弹窗弹出时这次录音被取消属于预期，授权后再按一次能正常识别。
- [ ] 没有 Google 服务的机型上能正常识别（这正是改成云端识别的原因）。
- [ ] 按住说话时切到后台或来电：录音取消。
- [ ] 打开登录页或设置页，确认时区正确。
- [ ] 记下哪些机型有厂商自己的后台限制或权限弹窗行为异常。

### Task 8.4: 上线顺序和 AWS 数据条款

- [ ] **Step 1: 核实 AWS 对 Transcribe 处理内容的数据使用条款。** 查 AWS 服务条款里关于 AI 服务内容用于改进服务的说明，以及如何通过 AWS Organizations 的「AI 服务选择退出策略」关闭；你的账号是否在 Organizations 下。需要的话先配置退出，并按实际情况修改 `backend/src/legal/seeds/privacy.html` 里语音信息和委托处理两处的措辞（只要 PR-B 还没合并，就不用再升一次版本号），重跑 `npx vitest run src/legal`。这是我记忆里的事项，没有在本次调研中核实。
- [ ] **Step 2: 合并 PR-A（Task 3.1）。** 它改了任务角色，CI 的 `deploy-backend.yml` 会触发并在更新应用栈时 AccessDenied，这是预期的。CI 已经把镜像推到了 ECR。
- [ ] **Step 3: 用管理员凭证手动发布应用栈。** 运行 `deploy/release.sh`。本机没有 Docker 时它会在前置检查退出（2026-12-15 观察到）：只有在确认镜像已经在 ECR 的前提下才能绕过这个检查，怎么绕、是否绕由你决定，我不替你做。
- [ ] **Step 4: 确认权限已生效。**

```bash
ROLE=$(aws cloudformation describe-stack-resource --stack-name mysecretary-app --logical-resource-id TaskRole --query 'StackResourceDetail.PhysicalResourceId' --output text)
aws iam get-role-policy --role-name "$ROLE" --policy-name stream-transcribe
```

Expected: 返回里有 `transcribe:StartStreamTranscription`。同时核实：这个动作是否可以限定资源（规格里写的是 `Resource: '*'`，IAM 动作名也来自记忆），Transcribe 单个流的最长时长，两个都查一下 AWS 文档，有出入就改 `deploy/cfn/app.yaml` 和设计文档。

- [ ] **Step 5: 合并 PR-B（Task 1.1、2.1、2.2、4.1）并等 CI 部署完成。** 部署后所有已登录用户下次打开应用会被要求重新确认隐私政策，这是升版本号的预期结果。
- [ ] **Step 6: 对线上做握手检查。**

```bash
# 没带令牌：应当返回 401
curl -i --http1.1 -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://mysecretary.curryxu.com/api/voice/transcribe
# 带令牌：应当返回 101 Switching Protocols（令牌用你测试账号登录拿到的 accessToken）
curl -i --http1.1 -H "Authorization: Bearer <accessToken>" -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://mysecretary.curryxu.com/api/voice/transcribe
```

Expected: 第一条 `HTTP/1.1 401 Unauthorized`，第二条 `HTTP/1.1 101 Switching Protocols`。这同时验证了 ALB 对 WebSocket 的支持（设计里的待核实项）。
- [ ] **Step 7: 合并 PR-C（Task 5.x、6.x、7.1）并发布客户端。** Android 由 `release-android.yml` 自动构建；iOS 按你现有的发布方式。发布后用线上后端把 Task 8.1 的场景快速再走一遍。

---

## 规格与任务的对照（自检记录）

| 规格里的要求（`specs/voice/input/spec.md`） | 落在哪些任务 |
|---|---|
| 按住说话与实时出字 | 5.2（文字拼接）、5.4（状态机和文字更新）、6.1（按钮）、6.2（输入框只读、追加在已有文字后、点数为 0 置灰） |
| 松开后文字进入输入框，不自动发送 | 5.4（3 秒兜底、空结果）、6.2（不弹键盘、`inputType`、发送后复位） |
| 取消录音 | 5.4（取消态松开、cancel）、6.1（上滑 80 像素、系统取消、横向不取消）、6.2（切后台和来电取消） |
| 录音时长上限与重复触发 | 5.4（60 秒、忽略重复按下）、2.1（服务端 60 秒）、6.2（上限提示） |
| 录音与朗读互斥 | 6.2（`_tts.stop()`、结束后重设会话、不动开关） |
| 语音转写接口 | 1.1（引擎）、2.1（协议状态机）、2.2（握手 401、路径、鉴权） |
| 语音识别的并发限制与服务端错误 | 2.1（idle、unavailable、busy）、2.2（每用户一路） |
| 音频只经后端转发，不留存 | 1.1、2.1、2.2（日志只记元数据，不记文字）、6.2（`inputType: 2` 请求体仍只有文字） |
| 麦克风权限与语音失败提示 | 5.3（401 与网络不通区分）、5.4（六条文案、刷新重连一次）、6.2（SnackBar） |
| 文字输入长度限制 | 6.2（不截断，沿用发送时校验） |

设计文档里的决定：中转而非直连（1.1 到 2.2）、引擎边界（1.1）、协议和段号（1.1、2.1）、握手鉴权不放 URL（2.2）、上限和并发（2.1、2.2）、不扣点（无需任务）、不留存（2.1、2.2）、客户端交互（5.4、6.1、6.2）、清理旧代码并保留 `getTimezone`（6.2、6.3）、隐私政策和版本号（4.1）、任务角色和配置（3.1）、文档（3.1、7.1）。设计里的「待确认」和 Open Questions 在 1.2（标点）、8.1（延迟和稳定化档位）、8.2 和 8.3（真机）、8.4（IAM 动作、单流最长时长、AWS 数据条款、ALB）里各有一个落点。

## 实现时要核实的几点

- AWS zh-CN 流式是否输出中文标点：Task 1.2，决定后面的任务要不要继续。
- `web_socket_channel` 把握手 401 包装成哪种异常：Task 5.3 的连接器测试会直接暴露，按测试结果改 `connect()`。
- `record` 在 iOS 上是否会自己改音频会话、与朗读的冲突：Task 6.2 在每次录音结束后重设朗读的会话作为保险，Task 8.2 真机验证（含蓝牙耳机）。
- `transcribe:StartStreamTranscription` 的资源写法、单个流最长时长、AWS 的数据使用条款：Task 8.4。

## 计划的验证记录

这份计划的 Task 1.1 到 7.1（除 1.2 和第 8 节，它们需要你本人操作）已经在隔离的 git 工作树里被逐步执行过一遍：后端全量测试 728 个通过，前端全量测试 286 个通过，`flutter analyze` 的问题数从基线 22 降到 21。执行中发现并已改回本计划的问题：

- 后端依赖安装需要 `--legacy-peer-deps`（Task 1.1 Step 1）。
- `voice-session.ts` 里先赋值再 `await` 之后的阶段比较会被 TypeScript 收窄，导致 `npm run build` 报 TS2367（Task 2.1 Step 4）。
- 网关集成测试里有两处没有等服务端处理完断开，会随机失败（Task 2.2 Step 5）。
- 控制器里多了一个多余的 `dart:typed_data` 导入（Task 5.4 Step 3）。
- 规格里「语音文字超过 500 字」在控制器层没有测试，已补一条（Task 5.4 Step 1）。
- 确认无需改动的高风险点：`web_socket_channel` 3.x 把握手 401 包装成带 `WebSocketException` 的 `WebSocketChannelException`，Task 5.3 的写法能通过；`record` 7.2.0 的 `AudioRecorder`、`hasPermission`、`startStream`、`RecordConfig` 签名和计划一致。

**没有被验证到的部分**：iOS 的 Swift 改动没有在 Xcode 里编译（那台机器没有 Xcode）；Android 的 Kotlin 改动只做了 `grep` 检查，没有编译；Task 1.2 的标点问题和延迟数据、第 8 节的全部真机场景都还没有任何真实数据。


---

## 合入 main 后的补充（对应 tasks.md 第 9 节）

这一节不是逐步骤的计划，而是第 9 节的做法和约定，供之后读这份变更的人对照。

**为什么有这一节：** 计划写完之后，main 又合入了 #53 到 #57，其中 #56 把应用改成中英文界面，并新增两条硬规则：`frontend/test/no_hardcoded_cjk_test.dart`（`lib` 里不许写死中文界面文字）和 `frontend/test/l10n_parity_test.dart`（`app_zh.arb` 与 `app_en.arb` 的键一一对应）。同时隐私政策拆成了中英文四份。产品又补充了一条要求：识别不看界面语言，用户可能中英文混着说。

**协议约定：** 没有语言字段。`start` 帧仍是 `{"type":"start"}`，识别哪些语言由后端配置 `aws_transcribe.languages`（默认 `zh-CN,en-US`）和 `preferred_language`（默认 `zh-CN`）决定；只配一种语言时用固定的 `LanguageCode`。曾经实现过「`start` 帧带 `language`、跟随界面语言」的方案，发现与混说的要求不符后撤销，没有进入任何提交。

**各项的范围：**
- 9.1：只做合并和冲突解决，不改行为。
- 9.2：`backend/src/voice/aws-transcribe.engine.ts` 及其测试、`backend/config.example.yaml`、`backend/scripts/transcribe-wav.mjs`。
- 9.3：`frontend/lib/services/voice/`、`frontend/lib/pages/chat/`、`frontend/lib/l10n/*.arb` 及重新生成的 `app_localizations*.dart`、对应测试。不改协议、不改连接。
- 9.4：`backend/src/legal/` 下的四份协议、`legal.seed.ts`、`legal.seed.spec.ts`、`privacy-voice.spec.ts`。中英文结构必须一一对应，英文版不能有汉字，不能声称 AWS 一侧不保存音频。
- 9.5：`frontend/lib/pages/chat/widgets/voice_mic_button.dart` 和 `backend/src/voice/voice-session.ts`，各带测试。

**验证命令：** 后端 `cd backend && npm test && npm run build`；前端 `cd frontend && flutter test && dart analyze`（工作树路径含中文，不用 `flutter analyze`）；`openspec validate add-streaming-voice-input --strict`。
