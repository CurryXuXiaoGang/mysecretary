import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { fingerprint } from '../../../deploy/lambda/error-triage/fingerprint.mjs';
import { parseErrorEvent } from '../../../deploy/lambda/error-triage/parse.mjs';
import { redactRecord, withholdIfSuspicious } from '../../../deploy/lambda/error-triage/redact.mjs';
import { captureLogs } from '../testing/logs';
import { sample, startClientErrorsApp } from './testing/client-errors-app';
import { writeSampleMap } from './testing/source-map';

// 接口真实写出的日志行，交给错误分诊 Lambda 的解析、脱敏、闸门和指纹走一遍
describe('客户端错误进分诊', () => {
  let app: NestExpressApplication;
  let url: string;
  let dir: string;
  let logs: ReturnType<typeof captureLogs>;
  const clock = { now: 0 };

  const DART = sample({
    frames: [
      { fn: 'State.setState', file: 'package:flutter/src/widgets/framework.dart', line: 1199, col: 9 },
      { fn: 'ChatPage.build.<anonymous_closure>', file: 'package:mysecretary/pages/chat/chat_page.dart', line: 12, col: 5 },
      { fn: '_rootRunUnary', file: 'dart:async/zone.dart', line: 1407, col: 47 },
    ],
  });
  const webAt = (col: number, file = '/assets/index-AbC123_x.js') =>
    sample({ platform: 'web', type: 'TypeError', page: '/plugins/:id', appVersion: '2026.12.29', frames: [{ fn: 'xY', file, line: 1, col }] });

  // 构建编号混着大小写字母和数字：不处理就会被分诊当成密钥
  const BUILD_ID = 'aB3dE6f9012345678901234567890abcdef01234';
  const ANDROID = sample({
    type: 'AndroidNativeCrash.SIG11',
    frames: [
      { fn: 'abort', file: 'so:libc.so', line: 0, col: 654321, id: BUILD_ID },
      { fn: '+0x1a2b3c', file: 'so:libapp.so', line: 0, col: 1715004, id: BUILD_ID },
      { fn: 'FlutterMain', file: 'so:libflutter.so', line: 0, col: 4_294_967_295, id: BUILD_ID },
    ],
  });
  const JAVA = sample({
    type: 'java.lang.IllegalStateException',
    frames: [
      { fn: 'Looper.loop', file: 'java:android.os.Looper', line: 288, col: 0 },
      { fn: 'MainActivity.lambda$onCreate$0', file: 'java:com.curryxu.mysecretary.MainActivity$1', line: 12, col: 0 },
    ],
  });
  const IOS = sample({
    platform: 'ios',
    type: 'iOSCrash.SIG6',
    frames: ['UIKitCore', 'Runner', 'App', 'Flutter'].map((name, i) => ({
      fn: `+0x${i}f`,
      file: `macho:${name}`,
      line: 0,
      col: 100 + i,
      id: '4C4C44D7-5555-3144-A1B2-0123456789AB',
    })),
  });
  // 二进制名带 auth、token 这类词时也不能被当成键值对扣掉
  const AUTH_NAMES = sample({
    platform: 'ios',
    type: 'iOSHang',
    frames: ['FirebaseAuth', 'CryptoTokenKit'].map((name) => ({ file: `macho:${name}`, line: 0, col: 1, id: '4C4C44D7-5555-3144-A1B2-0123456789AB' })),
  });

  // 全是数字的编号也不能被当成长号码抹掉
  const DIGIT_IDS = sample({
    platform: 'ios',
    type: 'iOSCrash',
    frames: ['1'.repeat(64), '12345678-1234-1234-1381-380013800013'].map((id, i) => ({ file: `macho:lib${i}`, line: 0, col: 1, id })),
  });

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'crash-triage-'));
    writeSampleMap(dir, 'index-AbC123_x.js');
    ({ app, url } = await startClientErrorsApp(clock, dir));
  });
  beforeEach(() => {
    clock.now += 48 * 3_600_000; // 每个用例都是新的一天，限额互不影响
    logs = captureLogs();
  });
  afterEach(() => logs.restore());
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function triage(body: object) {
    const before = logs.lines().length;
    await request(url).post('/api/client-errors').send(body).expect(204);
    const added = logs.lines().slice(before);
    expect(added).toHaveLength(1);
    const parsed = parseErrorEvent(added[0])!;
    const { withheld, ...rec } = withholdIfSuspicious(redactRecord(parsed));
    return { parsed, rec, withheld, fp: fingerprint({ project: 'mysecretary', context: rec.context, message: rec.message, stack: rec.stack }) };
  }

  it.each([
    ['Dart', DART],
    ['网页换算成功', webAt(1)],
    ['网页换算失败', webAt(1, '/assets/index-Zz_-9876.js')],
    ['没有帧', sample({ frames: [] })],
    ['Java', JAVA],
    ['Android 原生', ANDROID],
    ['iOS', IOS],
    ['二进制名像凭证词', AUTH_NAMES],
    ['构建编号全是数字', DIGIT_IDS],
  ])('%s：内容原样进 Issue，不扣留', async (_name, body) => {
    const { parsed, rec, withheld } = await triage(body);
    expect(parsed.context).toBe('ClientCrash');
    expect(parsed.message).toContain('客户端崩溃');
    expect(rec).toMatchObject(parsed);
    expect(withheld).toBe(false);
  });

  it.each([
    ['Java', JAVA, 1],
    ['Android 原生', ANDROID, 1],
    ['iOS', IOS, 1],
  ])('%s：指纹按第一个应用帧区分', async (_name, body, appIndex) => {
    const frames = body.frames as { fn: string }[];
    const replaced = (index: number) => ({ ...body, frames: frames.map((f, i) => (i === index ? { ...f, fn: 'other' } : f)) });
    const base = await triage(body);
    expect((await triage(replaced(0))).fp).toBe(base.fp);
    expect((await triage(replaced(appIndex))).fp).not.toBe(base.fp);
  });

  it.each([
    ['android', 'AndroidNativeCrash', ANDROID],
    ['ios', 'iOSCrash', IOS],
  ])('%s：只有信号不同，指纹不同', async (_name, kind, body) => {
    const a = await triage({ ...body, type: `${kind}.SIG11` });
    const b = await triage({ ...body, type: `${kind}.SIG6` });
    expect(b.fp).not.toBe(a.fp);
  });

  it('符号都是 _kDart 占位名、偏移不同，指纹不同', async () => {
    const at = (col: number) => sample({ frames: [{ fn: '_kDartIsolateSnapshotInstructions', file: 'so:libapp.so', line: 0, col }] });
    expect((await triage(at(4096))).fp).not.toBe((await triage(at(8192))).fp);
  });

  it.each(['SessionToken', 'Session', 'Signature', 'Password', 'User', 'ApiSecret'])(
    '应用类名 %s：帧的行号保留，指纹取这一帧',
    async (name) => {
      const body = (fn: string) =>
        sample({
          type: 'java.lang.IllegalStateException',
          frames: [
            { fn, file: `java:com.curryxu.mysecretary.${name}`, line: 12345, col: 0 },
            { fn: 'main', file: 'package:mysecretary/main.dart', line: 1, col: 1 },
          ],
        });
      const a = await triage(body('a'));
      expect(a.rec.stack).toContain(`    at a (com.curryxu.mysecretary.${name}.class:12345:0)`);
      expect((await triage(body('b'))).fp).not.toBe(a.fp);
    },
  );

  it('换页面、版本、时间，指纹不变', async () => {
    const a = await triage(DART);
    const b = await triage({ ...DART, page: '/', appVersion: '9.9.9', occurredAt: '2027-01-01T00:00:00.000Z' });
    expect(b.fp).toBe(a.fp);
  });

  it('换平台、类型、出错位置，指纹都变', async () => {
    const fps = [
      await triage(DART),
      await triage({ ...DART, platform: 'ios' }),
      await triage({ ...DART, type: 'RangeError' }),
      await triage({ ...DART, frames: [{ fn: 'main', file: 'package:mysecretary/main.dart', line: 1, col: 1 }] }),
    ].map((r) => r.fp);
    expect(new Set(fps).size).toBe(4);
  });

  it('只换依赖包里的帧，指纹不变：取的是第一个应用帧', async () => {
    const a = await triage(DART);
    const b = await triage({ ...DART, frames: DART.frames.slice(1) });
    expect(b.fp).toBe(a.fp);
  });

  it('旧版网页换算不了时，构建哈希和压缩名不同也是同一个指纹', async () => {
    const a = await triage(webAt(1, '/assets/index-Zz_-9876.js'));
    const old = webAt(1, '/assets/index-11112222.js');
    const b = await triage({ ...old, frames: [{ ...old.frames[0], fn: 'qQ' }] });
    expect(b.fp).toBe(a.fp);
  });
});
