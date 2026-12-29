import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import request from 'supertest';
import { setupApp } from './app.setup';
import { HealthController } from './health/health.controller';

async function start(webDir: string, publicUrl = 'https://secretary.test') {
  process.env.WEB_DIR = webDir;
  const ref = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: ConfigService, useValue: new ConfigService({ auth: { login_url: 'http://login.test' }, app: { public_url: publicUrl } }) }],
  }).compile();
  const app = ref.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);
  delete process.env.WEB_DIR;
  return { app, url: await app.getUrl() };
}

describe('网页静态托管', () => {
  let dir: string;
  let app: NestExpressApplication;
  let url: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'a.js'), '1');
    writeFileSync(join(dir, 'assets', 'a.js.map'), '{"sources":["secret.ts"]}');
    ({ app, url } = await start(dir));
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each(['/', '/login', '/task/1'])('%s 返回网页，不缓存，带 CSP', async (path) => {
    const res = await request(url).get(path);
    expect(res.status).toBe(200);
    expect(res.text).toContain('id="root"');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).toContain("connect-src 'self' wss://secretary.test http://login.test;");
  });
  it('本机是 http 时，语音地址是 ws://，端口照旧', async () => {
    const local = await start(dir, 'http://localhost:5173/');
    expect((await request(local.url).get('/')).headers['content-security-policy']).toContain("connect-src 'self' ws://localhost:5173 http://login.test;");
    await local.app.close();
  });
  it('脚本文件长期缓存', async () => {
    const res = await request(url).get('/assets/a.js');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
  it.each(['/api', '/api/no-such', '/API', '/API/no-such', '/Api/', '/assets/missing.js'])('%s 是 404', async (path) => {
    expect((await request(url).get(path)).status).toBe(404);
  });
  // map 只给后端换算堆栈用，不对外
  it.each(['/assets/a.js.map', '/assets/a.js.MAP', '/ASSETS/a.js.map', '/assets/a.js%2Emap', '/assets/a.js.ma%70', '/assets//a.js.map?x=1'])(
    '%s 是 404', async (path) => {
      const res = await request(url).get(path);
      expect(res.status).toBe(404);
      expect(res.text).not.toContain('secret');
    });
  it.each(['/health', '/health/', '/HEALTH'])('%s 不受影响', async (path) => {
    const res = await request(url).get(path);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('id="root"');
  });
  it('WEB_DIR 是相对路径、路径里带点开头的目录时也能返回网页', async () => {
    const hidden = join(dir, '.hidden');
    mkdirSync(hidden);
    writeFileSync(join(hidden, 'index.html'), '<div id="root"></div>');
    const other = await start(relative(process.cwd(), hidden));
    expect((await request(other.url).get('/login')).status).toBe(200);
    await other.app.close();
  });
  it('目录不存在时照常启动，/ 是 404', async () => {
    const other = await start(join(dir, 'nope'));
    expect((await request(other.url).get('/')).status).toBe(404);
    await other.app.close();
  });
});
