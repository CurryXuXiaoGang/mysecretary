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
