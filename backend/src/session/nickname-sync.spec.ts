import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { sessionConfig, LOGIN_URL } from '../testing/session';
import { User } from '../users/entities/user.entity';
import { NicknameFetch, NicknameRejected, NicknameSync, NicknameUnavailable, parseNicknameRev } from './nickname-sync';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User]);

const reply = (status: number, body: unknown) => async () =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const ok = (nickname: string, nicknameRev: number, applied = true) => reply(200, { applied, nickname, nicknameRev });

describe('parseNicknameRev', () => {
  it('只认 0 到 2147483647 的整数', () => {
    expect([0, 1, 2147483647].map(parseNicknameRev)).toEqual([0, 1, 2147483647]);
    for (const raw of [undefined, null, '1', -1, 1.5, NaN, 2147483648]) expect(parseNicknameRev(raw)).toBeUndefined();
  });
});

describe.skipIf(!ds)('NicknameSync', () => {
  const sync = (fetcher: NicknameFetch) => new NicknameSync(sessionConfig(), ds!, fetcher);
  const users = () => ds!.getRepository(User);
  const row = async (id: string) => {
    const u = await users().findOneByOrFail({ id });
    return { nickname: u.nickname, nicknameRev: u.nicknameRev };
  };
  const seed = (id: string, extra: Partial<User> = {}) => users().save(users().create({ id, nickname: '阿明', nicknameRev: 0, ...extra }));

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users CASCADE');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('push：用本人令牌 POST，不带 ifRev，最多等 5 秒，任何 2xx 都算成功', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetcher = vi.fn(reply(201, { applied: true, nickname: '小红', nicknameRev: 2 }));
    await expect(sync(fetcher).push('tok', '小红')).resolves.toEqual({ applied: true, nickname: '小红', nicknameRev: 2 });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${LOGIN_URL}/api/auth/nickname/sync`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok', 'Content-Type': 'application/json', 'Accept-Language': 'zh' });
    expect(JSON.parse(String(init.body))).toEqual({ nickname: '小红' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(5_000);
  });

  it('push：400 带出对方的响应体', async () => {
    const body = { statusCode: 400, message: '昵称不合规' };
    const error = await sync(reply(400, body)).push('tok', 'x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NicknameRejected);
    expect((error as NicknameRejected).body).toEqual(body);
  });

  it.each([
    ['401', reply(401, {})],
    ['429', reply(429, {})],
    ['500', reply(500, 'oops')],
    ['超时', async () => Promise.reject(new DOMException('timeout', 'TimeoutError'))],
    ['不是 JSON', reply(200, '<html>')],
    ['null', reply(200, 'null')],
    ['缺 applied', reply(200, { nickname: '小红', nicknameRev: 1 })],
    ['昵称不合格', reply(200, { applied: true, nickname: '', nicknameRev: 1 })],
    ['次数不是整数', reply(200, { applied: true, nickname: '小红', nicknameRev: '1' })],
  ] as [string, NicknameFetch][])('push：%s 算不可用', async (_label, fetcher) => {
    await expect(sync(fetcher).push('tok', '小红')).rejects.toBeInstanceOf(NicknameUnavailable);
  });

  it('adopt 只往大写；fillEmpty 只填空的；saveLocal 只要求资料正常', async () => {
    const s = sync(ok('x', 1));
    await seed('1', { nicknameRev: 2 });
    await s.adopt('1', '旧', 1);
    await s.adopt('1', '旧', 2);
    await s.fillEmpty('1', '旧');
    expect(await row('1')).toEqual({ nickname: '阿明', nicknameRev: 2 });
    await s.adopt('1', '小红', 3);
    expect(await row('1')).toEqual({ nickname: '小红', nicknameRev: 3 });
    await seed('2', { nickname: null });
    await s.fillEmpty('2', '小明');
    expect(await row('2')).toEqual({ nickname: '小明', nicknameRev: 0 });
  });

  it('已注销的资料什么都写不进；测试账户只有 saveLocal 写得进', async () => {
    const s = sync(ok('x', 1));
    await seed('1', { status: 2, nickname: null });
    await seed('0', { isTest: true, nickname: null });
    for (const id of ['1', '0']) {
      await s.adopt(id, '小红', 5);
      await s.fillEmpty(id, '小红');
      expect(await row(id)).toEqual({ nickname: null, nicknameRev: 0 });
    }
    await s.saveLocal('1', '小红');
    await s.saveLocal('0', '小红');
    expect((await row('1')).nickname).toBeNull();
    expect((await row('0')).nickname).toBe('小红');
  });

  it('align：带 ifRev 0、最多等 2 秒，按返回值保存', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetcher = vi.fn(ok('小红', 1, false));
    await seed('1');
    await sync(fetcher).align('1', 'tok', '阿明');
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ nickname: '阿明', ifRev: 0 });
    expect(timeout).toHaveBeenCalledWith(2_000);
    expect(await row('1')).toEqual({ nickname: '小红', nicknameRev: 1 });
  });

  it.each([
    ['库里次数已经更大', 2],
    ['库里次数相同', 1],
  ])('align：回复（次数 1、旧名）晚到时%s，新名不被盖掉', async (_label, storedRev) => {
    await seed('1');
    const fetcher: NicknameFetch = async () => {
      // 回复还在路上时，改名那次已经先存下了
      await users().update('1', { nickname: '新名', nicknameRev: storedRev });
      return ok('旧名', 1)();
    };
    await sync(fetcher).align('1', 'tok', '阿明');
    expect(await row('1')).toEqual({ nickname: '新名', nicknameRev: storedRev });
  });

  it('align：同时发起只调一次；失败 1 分钟内不重试，之后重试', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = vi.fn(reply(500, {}));
    const s = sync(fetcher);
    await seed('1');
    await Promise.all([1, 2, 3].map(() => s.align('1', 'tok', '阿明')));
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(59_000);
    await s.align('1', 'tok', '阿明');
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    await s.align('1', 'tok', '阿明');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await row('1')).toEqual({ nickname: '阿明', nicknameRev: 0 });
  });

  it('align：400 之后这个进程里不再为这个人调用，别人照常', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = vi.fn(reply(400, {}));
    const s = sync(fetcher);
    await seed('1');
    await s.align('1', 'tok', '阿明');
    vi.advanceTimersByTime(86_400_000);
    await s.align('1', 'tok', '阿明');
    expect(fetcher).toHaveBeenCalledTimes(1);
    await s.align('2', 'tok', '阿明');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await row('1')).toEqual({ nickname: '阿明', nicknameRev: 0 });
  });
});
