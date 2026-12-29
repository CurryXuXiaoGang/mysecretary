import { EventEmitter } from 'events';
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

  static async connect(url: string, token?: string, headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}): Promise<TestClient> {
    const ws = new WebSocket(url, { headers });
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
    authenticate: vi.fn(async ({ authorization: header }: { authorization?: string }, _test?: string) =>
      header === 'Bearer good-a' ? { userId: 'user-a' } : header === 'Bearer good-b' ? { userId: 'user-b' } : { status: 401 as const },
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

  it('Cookie、来源、测试账户头和地址参数 test 都交给鉴权；被拒时返回它给的状态', async () => {
    auth.authenticate.mockResolvedValueOnce({ userId: 'web' }).mockResolvedValueOnce({ status: 403 as never });
    (await TestClient.connect(`${url}?test=1`, undefined, { Cookie: 'cx_access=tok', Origin: 'http://secretary.test' })).close();
    expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ cookie: 'cx_access=tok', origin: 'http://secretary.test' }), '1');
    await expect(TestClient.connect(url, undefined, { 'X-Test-Account': '1' })).rejects.toMatchObject({ statusCode: 403 });
    expect(auth.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ 'x-test-account': '1' }), undefined);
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

  // 手机连上了但还没发 start（网络慢、用户连按），这种连接不算「进行中」。
  // 不取代它的话，用户重试要等它超时（5 秒）才不会收到 busy。
  it('同一用户上一条连接还没发 start：新连接取代它，不返回 busy', async () => {
    const stale = await TestClient.connect(url, 'good-a');
    const fresh = await TestClient.connect(url, 'good-a');
    fresh.send({ type: 'start' });
    await fresh.waitFor('ready');

    await vi.waitFor(() => expect(stale.closed).toBe(true));
    expect(fresh.messages.some((m) => m.type === 'error')).toBe(false);
    expect(engine.openCount).toBe(1);

    fresh.close();
    await vi.waitFor(() => expect(engine.sessions[0].aborted).toBe(true));
  });

  it('同一用户被取代的旧连接断开，不会误释放新连接的名额', async () => {
    const stale = await TestClient.connect(url, 'good-a');
    const fresh = await TestClient.connect(url, 'good-a');
    fresh.send({ type: 'start' });
    await fresh.waitFor('ready');
    await vi.waitFor(() => expect(stale.closed).toBe(true));

    const third = await TestClient.connect(url, 'good-a');
    expect(await third.waitFor('error')).toEqual({ type: 'error', code: 'busy' });

    fresh.close();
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

describe('VoiceGateway busy 分支：error 事件不抛异常', () => {
  it('busy ws 上 emit error 不会抛', () => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      const fakeEngine = { open: vi.fn() };
      const gateway = new VoiceGateway({} as never, {} as never, fakeEngine as never);

      const makeWs = () =>
        Object.assign(new EventEmitter(), { readyState: 1, send: vi.fn(), close: vi.fn() });

      const ws1 = makeWs();
      (gateway as any).onConnection(ws1, 'user-x');
      // 第一条已经发过 start 才算进行中；没发 start 的会被新连接取代，走不到 busy 分支
      ws1.emit('message', Buffer.from(JSON.stringify({ type: 'start' })), false);

      const ws2 = makeWs();
      (gateway as any).onConnection(ws2, 'user-x');

      // 修复前：busy 分支没有 error 监听，emit('error') 会抛出
      // 修复后：有空监听器，不抛
      expect(() => ws2.emit('error', new Error('x'))).not.toThrow();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});
