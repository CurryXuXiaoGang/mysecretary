import { IncomingMessage, Server, STATUS_CODES } from 'http';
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
  private readonly activeSessions = new Map<string, VoiceSession>();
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
    const testHeader = req.headers['x-test-account'];
    const result = await this.auth.authenticate(req.headers.authorization, typeof testHeader === 'string' ? testHeader : undefined);
    if (!('userId' in result)) {
      socket.end(`HTTP/1.1 ${result.status} ${STATUS_CODES[result.status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, result.userId));
  }

  private onConnection(ws: WebSocket, userId: string): void {
    const existing = this.activeSessions.get(userId);
    if (existing && !existing.replaceIfNotStarted()) {
      ws.on('error', () => undefined);
      ws.send(JSON.stringify({ type: 'error', code: 'busy' }));
      ws.close();
      this.logger.log(`语音识别被拒 user=${userId} reason=busy`);
      return;
    }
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
      onClosed: (info) => {
        // 被取代的旧会话关闭时，名额已经属于新会话，不能删
        if (this.activeSessions.get(userId) === session) this.activeSessions.delete(userId);
        this.logger.log(
          `语音识别结束 user=${userId} outcome=${info.outcome} durationMs=${info.durationMs} startAfterMs=${info.startAfterMs ?? '-'} ` +
            `audioBytes=${info.audioBytes} peak=${info.audioPeak} results=${info.results} textChars=${info.textChars}`,
        );
      },
    });
    this.activeSessions.set(userId, session);

    ws.on('message', (data, isBinary) => {
      if (isBinary) session.handleBinary(toBuffer(data));
      else session.handleText(data.toString());
    });
    ws.on('close', () => session.handleClose());
    ws.on('error', () => session.handleClose());
  }
}
