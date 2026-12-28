import { readFileSync } from 'fs';
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { AddressInfo } from 'net';
import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { WebSocket } from 'ws';
import { AwsTranscribeEngine } from './aws-transcribe.engine';
import { SpeechEngine } from './speech-engine';
import { VoiceAuth } from './voice-auth';
import { VOICE_PATH, VoiceGateway } from './voice.gateway';

// 默认跳过。其他测试都用假的识别服务，抓不到「AWS 要收到音频才回应」这类只有真服务才有的行为。
// 改引擎、会话或网关之后手动跑一遍：
//   VOICE_SMOKE_PCM=/path/a.pcm npx vitest run src/voice/real-aws.smoke.spec.ts
// 音频要求 16kHz、单声道、16 位小端 PCM、没有文件头；凭证走 AWS 默认凭证链，每次约几秒音频的费用。
const pcmPath = process.env.VOICE_SMOKE_PCM;

describe.skipIf(!pcmPath)('真实 AWS：手机 → 网关 → 会话 → 引擎 → AWS', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        VoiceGateway,
        { provide: VoiceAuth, useValue: { authenticate: async () => ({ userId: 'smoke-user' }) } },
        { provide: SpeechEngine, useValue: new AwsTranscribeEngine(new ConfigService({})) },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    url = `ws://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}${VOICE_PATH}`;
  });

  afterAll(async () => app.close());

  it('按住说完松手：先 ready，再有文字，松手后收到 done 且全文不为空', async () => {
    const pcm = readFileSync(pcmPath as string);
    const ws = new WebSocket(url, { headers: { Authorization: 'Bearer smoke' } });
    const messages: { type: string; text?: string; code?: string }[] = [];
    ws.on('message', (data, isBinary) => {
      if (!isBinary) messages.push(JSON.parse(data.toString()));
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    ws.send(JSON.stringify({ type: 'start' }));
    await vi.waitFor(() => expect(messages.some((m) => m.type === 'ready')).toBe(true), { timeout: 3000 });
    for (let i = 0; i < pcm.length; i += 3200) {
      ws.send(pcm.subarray(i, i + 3200), { binary: true });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    ws.send(JSON.stringify({ type: 'stop' }));
    await vi.waitFor(() => expect(messages.some((m) => m.type === 'done' || m.type === 'error')).toBe(true), { timeout: 8000 });

    const end = messages.find((m) => m.type === 'done' || m.type === 'error');
    expect(end?.type, `服务端报错：${end?.code}`).toBe('done');
    expect(end?.text?.length).toBeGreaterThan(0);
    expect(messages.some((m) => (m.type === 'partial' || m.type === 'final') && m.text)).toBe(true);
    ws.close();
  }, 40000);
});
