import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { captureLogs } from '../testing/logs';
import { sample, startClientErrorsApp } from './testing/client-errors-app';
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

  const JAVA = { fn: 'MainActivity.onCreate', file: 'java:com.curryxu.mysecretary.MainActivity', line: 12, col: 0 };
  const SO = { fn: '+0x1a2b', file: 'so:libc++_shared.so', line: 0, col: 2 ** 40, id: '0123456789abcdef0123456789abcdef01234567' };
  const MACHO = { file: 'macho:Runner', line: 0, col: 6699, id: '4C4C44D7-5555-3144-A1B2-0123456789AB' };

  it.each([
    ['Java 帧', JAVA],
    ['Java 内部类和构造方法', { ...JAVA, fn: '<init>', file: `java:a.B$1${'c'.repeat(174)}`, line: 0 }],
    ['Android 原生帧', SO],
    ['iOS 帧', MACHO],
    ['id 是 null', { ...SO, id: null }],
    ['id 顶到 64 个字符', { ...SO, id: 'a'.repeat(64) }],
  ])('原生帧收下：%s', async (_name, f) => {
    expect((await post(sample({ frames: [f] }))).status).toBe(204);
  });

  it.each(['AndroidNativeCrash.SIG11', 'iOSCrash', 'java.lang.IllegalStateException'])('原生的类型名 %s 收下', async (type) => {
    expect((await post(sample({ type }))).status).toBe(204);
  });

  it.each<[string, Record<string, unknown>]>([
    ['java 类名含空格', { ...JAVA, file: 'java:a sentence here' }],
    ['java 类名含斜杠', { ...JAVA, file: 'java:com/curryxu/A' }],
    ['java 类名超过 180 个字符', { ...JAVA, file: `java:${'a'.repeat(181)}` }],
    ['java 类名含 ..', { ...JAVA, file: 'java:a..b' }],
    ['java 类名为空', { ...JAVA, file: 'java:' }],
    ['java 带偏移', { ...JAVA, col: 1 }],
    ['java 行号太大', { ...JAVA, line: 10_000_001 }],
    ['java 带 id', { ...JAVA, id: SO.id }],
    ['so 库名含空格', { ...SO, file: 'so:lib a.so' }],
    ['so 库名含斜杠', { ...SO, file: 'so:/system/lib64/libc.so' }],
    ['so 库名超过 80 个字符', { ...SO, file: `so:${'a'.repeat(81)}` }],
    ['so 带行号', { ...SO, line: 1 }],
    ['so 偏移超过 2^40', { ...SO, col: 2 ** 40 + 1 }],
    ['so 偏移是负数', { ...SO, col: -1 }],
    ['macho 名含冒号', { ...MACHO, file: 'macho:a:b' }],
    ['macho 带行号', { ...MACHO, line: 1 }],
    ['macho 偏移超过 2^40', { ...MACHO, col: 2 ** 40 + 1 }],
    ['id 太短', { ...SO, id: 'abcdef0' }],
    ['id 超过 64 个字符', { ...SO, id: 'a'.repeat(65) }],
    ['id 含非十六进制字符', { ...SO, id: 'abcdefgh' }],
    ['id 含空格', { ...SO, id: 'abcd abcd' }],
    ['id 全是 -', { ...SO, id: '--------' }],
    ['Dart 帧带 id', { ...sample().frames[0], id: SO.id }],
    ['网页帧带 id', { file: '/assets/app.js', line: 1, col: 1, id: SO.id }],
    ['Dart 帧的列号不能用原生偏移的范围', { ...sample().frames[0], col: 2 ** 40 }],
    ['fn 中间有 +', { ...SO, fn: 'abort+164' }],
    ['fn 开头两个 +', { ...SO, fn: '++a' }],
    ['fn 开头 + 之后含空格', { ...SO, fn: '+a b' }],
  ])('原生帧拒绝：%s', async (_name, f) => {
    expect((await post(sample({ frames: [f] }))).status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('有 id 的二进制在消息里追加一行，每个一次，最多 8 个，id 分成短段', async () => {
    const lib = (i: number) => ({ file: `so:lib${i}.so`, line: 0, col: i, id: `${i}0123456789ABCDEF0123456789abcdef` });
    const res = await post(sample({ frames: [MACHO, lib(1), lib(1), { ...lib(2), id: undefined }, ...[2, 3, 4, 5, 6, 7, 8, 9].map(lib)] }));
    expect(res.status).toBe(204);
    const lines = String(errors()[0].message).split('\n').slice(2);
    expect(lines).toEqual([
      '二进制 Runner 4c4c44d755-553144a1b2-0123456789-ab',
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => `二进制 lib${i}.so ${i}012345678-9abcdef012-3456789abc-def`),
    ]);
  });

  it('应用的二进制排在第 9 个以后也不会被截掉', async () => {
    const at = (file: string) => ({ file, line: 0, col: 1, id: 'abcdef01' });
    const system = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => at(`so:lib${i}.so`));
    await post(sample({ frames: [...system, at('so:libapp.so'), at('so:libflutter.so'), at('macho:Runner'), at('macho:App'), at('macho:Flutter')] }));
    const names = String(errors()[0].message).split('\n').slice(2).map((l) => l.split(' ')[1]);
    expect(names).toEqual(['libapp.so', 'libflutter.so', 'Runner', 'App', 'Flutter', 'lib1.so', 'lib2.so', 'lib3.so']);
  });

  it.each([
    ['AndroidNativeCrash.SIG4', 'AndroidNativeCrash.SIGILL'],
    ['AndroidNativeCrash.SIG5', 'AndroidNativeCrash.SIGTRAP'],
    ['AndroidNativeCrash.SIG6', 'AndroidNativeCrash.SIGABRT'],
    ['AndroidNativeCrash.SIG7', 'AndroidNativeCrash.SIGBUS'],
    ['AndroidNativeCrash.SIG8', 'AndroidNativeCrash.SIGFPE'],
    ['AndroidNativeCrash.SIG11', 'AndroidNativeCrash.SIGSEGV'],
    ['AndroidNativeCrash.SIG31', 'AndroidNativeCrash.SIGSYS'],
    ['iOSCrash.SIG7', 'iOSCrash.SIGEMT'],
    ['iOSCrash.SIG10', 'iOSCrash.SIGBUS'],
    ['iOSCrash.SIG11', 'iOSCrash.SIGSEGV'],
    ['iOSCrash.SIG12', 'iOSCrash.SIGSYS'],
    ['AndroidNativeCrash.SIG99', 'AndroidNativeCrash.SIG99'],
    ['iOSCrash', 'iOSCrash'],
    ['Other.SIG11', 'Other.SIG11'],
  ])('类型 %s 在消息首行记成 %s', async (type, logged) => {
    await post(sample({ type }));
    expect(String(errors()[0].message).split('\n')[0]).toBe(`客户端崩溃 android ${logged}`);
  });

  it('30 帧原生帧顶到上限仍然收下', async () => {
    const full = { ...SO, fn: `+${'f'.repeat(120)}`, file: `so:${'a'.repeat(80)}`, id: 'a'.repeat(64) };
    expect((await post(sample({ frames: Array(30).fill(full) }))).status).toBe(204);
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
    ['occurredAt 只有日期', sample({ occurredAt: '2026-12-29' })],
    ['occurredAt 没有时区', sample({ occurredAt: '2026-12-29T01:02:03' })],
    ['occurredAt 是周日期', sample({ occurredAt: '2026-W53-2T01:02:03Z' })],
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

  // 用字符串发：测试自己的 JSON.stringify 也会被几千层嵌套撑爆
  const nested = (depth: number) => `${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}`;
  const postRaw = (body: string) => request(url).post('/api/client-errors').set('Content-Type', 'application/json').send(body);

  it.each([
    ['多余字段', () => JSON.stringify({ ...sample(), type: undefined, extra: 0 }).replace('"extra":0', `"extra":${nested(2000)}`)],
    ['type', () => JSON.stringify(sample({ type: 0 })).replace('"type":0', `"type":${nested(2000)}`)],
    ['帧', () => JSON.stringify(sample({ frames: [0] })).replace('[0]', `[${nested(2000)}]`)],
  ])('%s嵌套 2000 层：返回 400，不记日志', async (_name, body) => {
    expect((await postRaw(body())).status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('其余字段都合规、多余字段嵌套 2000 层：返回 400，不记日志', async () => {
    const res = await postRaw(JSON.stringify({ ...sample(), extra: 0 }).replace('"extra":0', `"extra":${nested(2000)}`));
    expect(res.status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('16KB 里塞满的数组嵌套：返回 400，不记日志', async () => {
    const body = JSON.stringify({ ...sample(), extra: 0 }).replace('"extra":0', `"extra":${'['.repeat(7500)}${']'.repeat(7500)}`);
    expect((await postRaw(body)).status).toBe(400);
    expect(logs.lines()).toEqual([]);
  });

  it('请求体超过 16KB：返回 413，不记日志', async () => {
    expect((await post(sample({ extra: 'a'.repeat(17_000) }))).status).toBe(413);
    expect((await request(url).post('/API/client-errors/?a=1').send(sample({ extra: 'a'.repeat(17_000) }))).status).toBe(413);
    expect(logs.lines()).toEqual([]);
  });

  it('每个字段都顶到上限的 30 帧仍然收下', async () => {
    const full = { fn: 'f'.repeat(120), file: `package:${'a'.repeat(192)}`, line: 10_000_000, col: 10_000_000 };
    expect((await post(sample({ frames: Array(30).fill(full) }))).status).toBe(204);
  });

  it.each(['2026-12-29T01:02:03Z', '2026-12-29T01:02:03.123456Z', '2026-12-29T09:02:03.000+08:00'])('occurredAt 是 %s 时收下', async (occurredAt) => {
    expect((await post(sample({ occurredAt }))).status).toBe(204);
  });

  it.each([
    ['/task/123', '/task/:id'],
    ['/task/123/456/', '/task/:id/:id/'],
    ['/plugins/v2', '/plugins/v2'],
  ])('页面 %s 记成 %s', async (page, logged) => {
    expect((await post(sample({ page }))).status).toBe(204);
    expect(errors()[0].message).toContain(`/ 页面 ${logged} /`);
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
