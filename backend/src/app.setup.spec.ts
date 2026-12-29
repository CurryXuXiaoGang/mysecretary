import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { Server } from 'http';
import { AddressInfo, connect, Socket } from 'net';
import { setTimeout as sleep } from 'timers/promises';
import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import request from 'supertest';
import { WebSocket, WebSocketServer } from 'ws';
import { createAppLogger } from './app.logger';
import { setupApp } from './app.setup';
import { HealthController } from './health/health.controller';
import { captureLogs } from './testing/logs';

@Controller('billing')
class SampleController {
  @Get('packages')
  packages() {
    return { ok: true };
  }
}

describe('HTTP setup (setupApp): everything under /api, except the load balancer health check', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [SampleController, HealthController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  it('serves routes under /api', async () => {
    const res = await request(baseUrl).get('/api/billing/packages');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('no longer serves the same route without the prefix', async () => {
    expect((await request(baseUrl).get('/billing/packages')).status).toBe(404);
  });

  it('keeps /health at the root for the load balancer, and does not duplicate it under /api', async () => {
    expect((await request(baseUrl).get('/health')).status).toBe(200);
    expect((await request(baseUrl).get('/api/health')).status).toBe(404);
  });
});

@Controller('stream')
class StreamController {
  @Get()
  async stream(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write('data: first\n\n');
    await sleep(2000);
    res.end('data: done\n\n');
  }
}

// 在一条裸 TCP 连接上发一次 /health，读到响应体为止
function getHealth(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    if (socket.destroyed) return reject(new Error('连接被服务端关闭'));
    let received = '';
    const done = (fn: () => void) => {
      socket.off('data', onData).off('close', onClose);
      fn();
    };
    const onData = (chunk: Buffer) => {
      received += chunk.toString();
      if (received.endsWith('}')) done(() => resolve(received));
    };
    const onClose = () => done(() => reject(new Error('连接被服务端关闭')));
    socket.on('data', onData).on('close', onClose);
    socket.write('GET /health HTTP/1.1\r\nHost: localhost\r\n\r\n');
  });
}

describe('HTTP keep-alive 要长于 ALB 空闲超时', () => {
  let app: NestExpressApplication;
  let server: Server;
  let port: number;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [StreamController, HealthController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0, '127.0.0.1');
    server = app.getHttpServer();
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await app.close();
  });

  // ALB 的空闲超时在 curryxu 仓库的 infra/cfn/shared.yaml 里（idle_timeout.timeout_seconds），那边改了这里要跟着改
  it('keep-alive 长于 ALB 空闲超时（120 秒），请求头超时再长一点', () => {
    const albIdleSeconds = 120;

    expect(server.keepAliveTimeout).toBeGreaterThan(albIdleSeconds * 1000);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
  });

  it('空闲超过 Node 默认的 5 秒后，同一条连接还能接着用', async () => {
    const socket = connect(port, '127.0.0.1');
    try {
      await getHealth(socket);
      await sleep(7000);
      expect(await getHealth(socket)).toContain('200 OK');
    } finally {
      socket.destroy();
    }
  }, 15_000);

  // 下面两条把超时缩短到几百毫秒，验证它到点时不会牵连长连接
  describe('超时到点时', () => {
    let original: number;
    beforeAll(() => {
      original = server.keepAliveTimeout;
      server.keepAliveTimeout = 200;
    });
    afterAll(() => {
      server.keepAliveTimeout = original;
    });

    it('进行中的流式回复不被切断', async () => {
      const res = await request(server).get('/api/stream');
      expect(res.text).toContain('data: done');
    });

    it('复用过的 keep-alive 连接升级成 WebSocket 后，空闲也不被关闭', async () => {
      const wss = new WebSocketServer({ noServer: true });
      server.once('upgrade', (req, socket, head) => {
        wss.handleUpgrade(req, socket, head, (ws) => ws.on('message', (data) => ws.send(data.toString())));
      });
      const socket = connect(port, '127.0.0.1');
      try {
        await getHealth(socket);
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { createConnection: () => socket });
        await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
        await sleep(2000);
        const echoed = new Promise((resolve, reject) => {
          ws.once('message', (data) => resolve(data.toString()));
          ws.once('close', () => reject(new Error('连接被关闭')));
        });
        ws.send('还在');
        expect(await echoed).toBe('还在');
      } finally {
        socket.destroy();
        wss.close();
      }
    });
  });
});

@Controller('echo')
class EchoController {
  @Post()
  echo(@Body() body: Record<string, unknown>) {
    if (body.boom) throw new Error('后端自己的错误');
    return body;
  }
}

// ERROR 日志会进公开 Issue，而请求体解析在登录守卫之前：匿名请求写在头里的话不能进日志
describe('请求体解析失败', () => {
  let app: NestExpressApplication;
  let url: string;
  let logs: ReturnType<typeof captureLogs>;

  beforeAll(async () => {
    const ref = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = ref.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
    setupApp(app);
    await app.listen(0);
    url = await app.getUrl();
  });
  beforeEach(() => {
    logs = captureLogs();
  });
  afterEach(() => logs.restore());
  afterAll(() => app.close());

  const post = (path: string, headers: Record<string, string>, body: string) =>
    request(url).post(path).set({ 'Content-Type': 'application/json', ...headers }).send(body);
  const big = JSON.stringify({ a: 'x'.repeat(200_000) });

  it.each<[string, number, Record<string, string>, string]>([
    ['不认识的 Content-Encoding', 415, { 'Content-Encoding': 'call john smith at 555 1234' }, '{}'],
    ['不认识的 charset', 415, { 'Content-Type': 'application/json; charset="call john smith"' }, '{}'],
    ['表单里不认识的 charset', 415, { 'Content-Type': 'application/x-www-form-urlencoded; charset="call john smith"' }, 'a=1'],
    ['谎称 gzip', 400, { 'Content-Encoding': 'gzip' }, 'call john smith'],
    ['超大请求体', 413, {}, big],
    ['JSON 语法错误', 400, {}, '{call john smith'],
  ])('%s：返回 %i，不记任何日志', async (_name, status, headers, body) => {
    for (const path of ['/api/echo', '/api/no-such', '/api/client-errors']) {
      const res = await post(path, headers, body);
      expect(res.status).toBe(status);
      expect(res.body.statusCode).toBe(status);
    }
    expect(logs.lines()).toEqual([]);
  });

  it('正常的 JSON 和表单请求不变', async () => {
    expect((await post('/api/echo', {}, '{"a":{"b":1}}')).body).toEqual({ a: { b: 1 } });
    expect((await post('/api/echo', { 'Content-Type': 'application/x-www-form-urlencoded' }, 'a[b]=1')).body).toEqual({ a: { b: '1' } });
    expect((await post('/api/echo', {}, JSON.stringify({ a: 'x'.repeat(50_000) }))).status).toBe(201);
  });

  it('后端自己抛的错误仍是 500 并记 ERROR', async () => {
    expect((await post('/api/echo', {}, '{"boom":true}')).status).toBe(500);
    expect(logs.records().map((r) => r.level)).toEqual(['error']);
    expect(logs.lines()[0]).toContain('后端自己的错误');
  });
});
