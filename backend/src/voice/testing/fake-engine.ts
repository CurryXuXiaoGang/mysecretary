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
