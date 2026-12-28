import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { captureLogs, sample, startClientErrorsApp } from './testing/client-errors-app';
import { writeSampleMap } from './testing/source-map';

const HOUR = 3_600_000;
const frame = (over: Record<string, unknown>) => ({ frames: [{ ...sample().frames[0], ...over }] });

describe('POST /api/client-errors', () => {
  let app: NestExpressApplication;
  let url: string;
  let dir: string;
  let clock: { now: number };
  let logs: ReturnType<typeof captureLogs>;

  const post = (body: unknown = sample(), ip = '203.0.113.7') =>
    request(url).post('/api/client-errors').set('X-Forwarded-For', ip).send(body as object);
  const errors = () => logs.records().filter((r) => r.level === 'error');
  const warnings = () => logs.records().filter((r) => r.level === 'warn');

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'crash-http-'));
    writeSampleMap(dir, 'index-AbC123_x.js');
    clock = { now: Date.parse('2026-12-29T02:00:00Z') };
    ({ app, url } = await startClientErrorsApp(clock, dir));
    logs = captureLogs();
  });
  afterEach(async () => {
    logs.restore();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('不带令牌也收下，返回 204，记成一条 ERROR', async () => {
    const res = await post();
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toMatchObject({
      context: 'ClientCrash',
      message: '客户端崩溃 android StateError\n版本 1.0.0+12 / 页面 /task/:id / 发生于 2026-12-29T01:02:03.000Z',
      stack: '    at ChatPage.build (package:mysecretary/pages/chat/chat_page.dart:12:5)',
    });
  });

  it('网页的帧按 WEB_DIR 里的 map 换算回源码', async () => {
    expect((await post(sample({ platform: 'web', type: 'TypeError', ...frame({ fn: 'xY', file: '/assets/index-AbC123_x.js', line: 1, col: 1 }) }))).status).toBe(204);
    expect(errors()[0].stack).toBe('    at sendMessage (src/pages/ChatPage.tsx:42:7)');
  });

  it('没有帧也收下，仍然只有一条 ERROR', async () => {
    expect((await post(sample({ frames: [] }))).status).toBe(204);
    expect(errors()).toHaveLength(1);
    expect(errors()[0].message).toContain('客户端崩溃 android StateError');
  });

  it('多余字段的值和来源 IP 不出现在任何日志里', async () => {
    const res = await post({ ...sample(), message: '聊天原文', userId: 'u-secret', ...frame({ message: '帧里的原文' }) });
    expect(res.status).toBe(204);
    expect(logs.lines().length).toBeGreaterThan(0);
    const all = logs.lines().join('\n');
    for (const text of ['聊天原文', 'u-secret', '帧里的原文', '203.0.113.7']) expect(all).not.toContain(text);
  });

  it.each<[string, unknown]>([
    ['缺 type', sample({ type: undefined })],
    ['type 含空格', sample({ type: 'State Error' })],
    ['type 含换行', sample({ type: 'StateError\n' })],
    ['type 不是字符串', sample({ type: ['StateError'] })],
    ['type 超过 80 个字符', sample({ type: 'a'.repeat(81) })],
    ['platform 不认识', sample({ platform: 'windows' })],
    ['page 带查询参数', sample({ page: '/task/1?q=a' })],
    ['appVersion 格式不对', sample({ appVersion: 'v1' })],
    ['occurredAt 不是 ISO 8601', sample({ occurredAt: '昨天' })],
    ['occurredAt 过长', sample({ occurredAt: `2026-12-29T01:02:03.${'1'.repeat(500)}Z` })],
    ['缺 frames', sample({ frames: undefined })],
    ['frames 不是数组', sample({ frames: sample().frames[0] })],
    ['frames 超过 30 个', sample({ frames: Array(31).fill(sample().frames[0]) })],
    ['帧是 null', sample({ frames: [null] })],
    ['帧是数组', sample({ frames: [[]] })],
    ['帧是数组套合规的帧', sample({ frames: [sample().frames] })],
    ['帧是字符串', sample({ frames: ['main'] })],
    ['fn 含空格', sample(frame({ fn: 'a b' }))],
    ['file 是完整网址', sample(frame({ file: 'https://evil.test/assets/a.js' }))],
    ['file 用 .. 穿越网页目录', sample(frame({ file: '/assets/../../config.js' }))],
    ['file 用 .. 穿越包目录', sample(frame({ file: 'package:mysecretary/../../etc/passwd' }))],
    ['file 超过 200 个字符', sample(frame({ file: `package:${'a'.repeat(200)}` }))],
    ['line 是负数', sample(frame({ line: -1 }))],
    ['line 是小数', sample(frame({ line: 1.5 }))],
    ['col 是字符串', sample(frame({ col: '5' }))],
    ['col 太大', sample(frame({ col: 10_000_001 }))],
    ['请求体是空数组', []],
    ['请求体是数组', [sample()]],
    ['请求体是空对象', {}],
  ])('%s：返回 400，不记日志', async (_name, body) => {
    expect((await post(body)).status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('没有请求体：返回 400，不记日志', async () => {
    expect((await request(url).post('/api/client-errors')).status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('同一 IP 第 21 条返回 429 且不记日志，过一小时恢复', async () => {
    for (let i = 0; i < 20; i++) expect((await post()).status).toBe(204);
    expect((await post()).status).toBe(429);
    expect(logs.lines()).toHaveLength(20);
    clock.now += HOUR;
    expect((await post()).status).toBe(204);
  });

  it('不同 IP 合计第 61 条返回 429，过一小时恢复', async () => {
    for (let i = 0; i < 60; i++) expect((await post(sample(), `203.0.113.${i}`)).status).toBe(204);
    expect((await post(sample(), '198.51.100.1')).status).toBe(429);
    clock.now += HOUR;
    expect((await post(sample(), '198.51.100.1')).status).toBe(204);
  });

  it('一天里第 6 种错误返回 204 但只记 WARN，前 5 种照常记 ERROR，过北京零点恢复', async () => {
    clock.now = Date.parse('2026-12-29T15:59:00Z'); // 北京 23:59
    for (const type of ['E1', 'E2', 'E3', 'E4', 'E5']) await post(sample({ type }));
    expect(errors()).toHaveLength(5);

    expect((await post(sample({ type: 'E6' }))).status).toBe(204);
    expect(errors()).toHaveLength(5);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].context).toBe('ClientCrash');
    expect(warnings()[0].message).toContain('客户端崩溃 android E6');

    await post(sample({ type: 'E1' }));
    expect(errors()).toHaveLength(6);

    clock.now = Date.parse('2026-12-29T16:00:00Z'); // 北京次日 00:00
    await post(sample({ type: 'E6' }));
    expect(errors()).toHaveLength(7);
  });

  it('平台、类型、第一个应用帧的文件和函数名都一样才算同一种，页面、版本、行号不算', async () => {
    await post();
    await post(sample({ page: '/', appVersion: '2.0.0', ...frame({ line: 99 }) }));
    await post(sample({ platform: 'ios' }));
    await post(sample({ type: 'RangeError' }));
    await post(sample(frame({ fn: 'ChatPage.dispose' })));
    await post(sample(frame({ file: 'package:mysecretary/main.dart' })));
    expect(errors()).toHaveLength(6); // 5 种，第一种两次
    await post(sample(frame({ fn: 'ChatPage.other' })));
    expect(errors()).toHaveLength(6);
    expect(warnings()).toHaveLength(1);
  });
});
