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
  private openTimer: NodeJS.Timeout | undefined;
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
    // 开流挂住时没有别的计时器兜底，连接又不一定会断，用户的名额会一直占着
    this.openTimer = setTimeout(() => this.fail('unavailable'), this.limits.idleAudioTimeoutMs);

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
    } finally {
      clearTimeout(this.openTimer);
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
    clearTimeout(this.openTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.maxTimer);
    clearTimeout(this.finishTimer);
    this.engineSession?.abort();
    this.pendingAudio = [];
    this.deps.transport.close();
    this.deps.onClosed({ durationMs: this.startedAt ? Date.now() - this.startedAt : 0, outcome });
  }
}
