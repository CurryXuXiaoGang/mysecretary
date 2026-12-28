import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { sessionConfig, signToken, testNicknameSync, testSession } from '../testing/session';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';
import { VoiceAuth } from '../voice/voice-auth';
import { NicknameFetch } from './nickname-sync';
import { AccountRef } from './session.service';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([User]);

const ok = (nickname: string, nicknameRev: number, applied = true): NicknameFetch => async () =>
  new Response(JSON.stringify({ applied, nickname, nicknameRev }), { status: 200 });
const fail = (status: number): NicknameFetch => async () => new Response('{}', { status });

describe.skipIf(!ds)('会话解析：昵称跟着账号', () => {
  const users = () => ds!.getRepository(User);
  const seed = (id: string, extra: Partial<User> = {}) => users().save(users().create({ id, nickname: '小明', nicknameRev: 1, ...extra }));
  const row = async (id: string) => {
    const u = await users().findOneByOrFail({ id });
    return { nickname: u.nickname, nicknameRev: u.nicknameRev };
  };
  const token = (sub: string, nickname?: string, rev?: unknown) =>
    signToken({ sub, ...(nickname !== undefined && { nickname }), ...(rev !== undefined && { nickname_rev: rev }) });

  function setup(impl: NicknameFetch = fail(500), owners: string[] = []) {
    const fetcher = vi.fn(impl);
    const session = testSession(ds!, { owners, nicknames: testNicknameSync(ds!, fetcher) });
    const guard = new JwtAuthGuard(new Reflector(), session, sessionConfig());
    const call = async (bearer: string, headers: Record<string, string> = {}) => {
      const request: { method: string; headers: Record<string, string>; user?: User; account?: AccountRef } = {
        method: 'GET',
        headers: { authorization: `Bearer ${bearer}`, ...headers },
      };
      const context = {
        getHandler: () => () => undefined,
        getClass: () => class {},
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext;
      await guard.canActivate(context);
      return request;
    };
    return { fetcher, session, call };
  }

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE users CASCADE');
  });

  it('建资料时记下修改次数', async () => {
    const { call } = setup();
    await call(token('7', '小明', 3));
    expect(await row('7')).toEqual({ nickname: '小明', nicknameRev: 3 });
  });

  it('次数更高：更新昵称，本次请求就看到新值', async () => {
    await seed('7');
    const request = await setup().call(token('7', ' 小红 ', 2));
    expect(request.user?.nickname).toBe('小红');
    expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 2 });
  });

  it('旧令牌不让昵称回退，相同次数也不改', async () => {
    await seed('7', { nickname: '小红', nicknameRev: 2 });
    const { call, fetcher } = setup();
    expect((await call(token('7', '小明', 1))).user?.nickname).toBe('小红');
    await call(token('7', '小明', 2));
    await call(token('7', '小明', 0));
    expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 2 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('一批带新令牌的并发请求都拿到新昵称', async () => {
    await seed('7');
    const { call } = setup();
    const requests = await Promise.all([1, 2, 3, 4].map(() => call(token('7', '小红', 2))));
    expect(requests.map((r) => r.user?.nickname)).toEqual(['小红', '小红', '小红', '小红']);
  });

  it.each([
    ['没有 nickname_rev', '小红', undefined],
    ['nickname_rev 不是整数', '小红', '5'],
    ['没有昵称', undefined, 5],
    ['昵称不合规', 'x'.repeat(21), 5],
  ])('%s：不改昵称和次数，不外调', async (_label, nickname, rev) => {
    await seed('7');
    const { call, fetcher } = setup();
    await call(token('7', nickname, rev));
    expect(await row('7')).toEqual({ nickname: '小明', nicknameRev: 1 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('account 只给令牌本人、且令牌带 nickname_rev 时', async () => {
    await seed('7');
    await seed('0', { isTest: true, nickname: '测试账户', nicknameRev: 0 });
    const { call } = setup(fail(500), ['7']);
    const bearer = token('7', '小明', 1);
    expect((await call(bearer)).account).toEqual({ token: bearer, nicknameRev: 1 });
    expect((await call(token('7', '小明'))).account).toBeUndefined();
    expect((await call(bearer, { 'x-test-account': '1' })).account).toBeUndefined();
  });

  it('带测试账户头：本人资料更新，测试账户昵称不变、不外调', async () => {
    await seed('7');
    await seed('0', { isTest: true, nickname: '测试账户', nicknameRev: 0 });
    const { call, fetcher } = setup(fail(500), ['7']);
    const request = await call(token('7', '小红', 2), { 'x-test-account': '1' });
    expect(request.user?.id).toBe('0');
    expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 2 });
    expect(await row('0')).toEqual({ nickname: '测试账户', nicknameRev: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('带测试账户头且需要首次对齐：用本人令牌和本人昵称对齐一次，测试账户不动', async () => {
    await seed('7', { nickname: '阿明', nicknameRev: 0 });
    await seed('0', { isTest: true, nickname: '测试账户', nicknameRev: 0 });
    const { call, fetcher } = setup(ok('阿明', 1), ['7']);
    const bearer = token('7', '小明', 0);
    const request = await call(bearer, { 'x-test-account': '1' });
    expect(request.user?.id).toBe('0');
    expect(request.account).toBeUndefined();
    await vi.waitFor(async () => expect(await row('7')).toEqual({ nickname: '阿明', nicknameRev: 1 }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [, init] = fetcher.mock.calls[0];
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${bearer}` });
    expect(JSON.parse(String(init.body))).toEqual({ nickname: '阿明', ifRev: 0 });
    expect(await row('0')).toEqual({ nickname: '测试账户', nicknameRev: 0 });
  });

  it('已注销的资料：401，昵称不写回，不外调', async () => {
    await seed('7', { status: 2, nickname: null, nicknameRev: 0 });
    const { call, fetcher } = setup();
    for (const rev of [5, 0]) await expect(call(token('7', '小红', rev))).rejects.toMatchObject({ status: 401 });
    expect(await row('7')).toEqual({ nickname: null, nicknameRev: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('语音握手同样更新', async () => {
    await seed('7');
    const { session } = setup();
    expect(await new VoiceAuth(session, sessionConfig()).authenticate({ authorization: `Bearer ${token('7', '小红', 2)}` })).toEqual({ userId: '7' });
    expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 2 });
  });

  describe('首次对齐', () => {
    const old = (nickname: string | null) => seed('7', { nickname, nicknameRev: 0 });

    it('两边不一样：以秘书为准，带 ifRev 0，按返回值保存', async () => {
      await old('阿明');
      const { call, fetcher } = setup(ok('阿明', 1));
      const bearer = token('7', '小明', 0);
      expect((await call(bearer)).user?.nickname).toBe('阿明');
      await vi.waitFor(async () => expect(await row('7')).toEqual({ nickname: '阿明', nicknameRev: 1 }));
      const [, init] = fetcher.mock.calls[0];
      expect(init.headers).toMatchObject({ Authorization: `Bearer ${bearer}` });
      expect(JSON.parse(String(init.body))).toEqual({ nickname: '阿明', ifRev: 0 });
    });

    it('账号没有昵称也算不一样', async () => {
      await old('阿明');
      const { call } = setup(ok('阿明', 1));
      await call(token('7', undefined, 0));
      await vi.waitFor(async () => expect(await row('7')).toEqual({ nickname: '阿明', nicknameRev: 1 }));
    });

    it('账号那边已经先改过（applied 为 false）：照返回值存', async () => {
      await old('阿明');
      const { call } = setup(ok('小红', 1, false));
      await call(token('7', '小明', 0));
      await vi.waitFor(async () => expect(await row('7')).toEqual({ nickname: '小红', nicknameRev: 1 }));
    });

    it('秘书没有昵称：直接取令牌里的，不外调', async () => {
      await old(null);
      const { call, fetcher } = setup();
      expect((await call(token('7', '小明', 0))).user?.nickname).toBe('小明');
      expect(await row('7')).toEqual({ nickname: '小明', nicknameRev: 0 });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('两边相同、两边都空：什么都不做', async () => {
      const { call, fetcher } = setup();
      await old('小明');
      await call(token('7', '小明', 0));
      await ds!.query('TRUNCATE users CASCADE');
      await old(null);
      await call(token('7', undefined, 0));
      expect(await row('7')).toEqual({ nickname: null, nicknameRev: 0 });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('令牌没有 nickname_rev：一次都不调', async () => {
      await old('阿明');
      const { call, fetcher } = setup();
      await call(token('7', '小明'));
      expect(fetcher).not.toHaveBeenCalled();
    });

    it('登录服务一直不返回：原请求照常完成，并发请求只发一次', async () => {
      await old('阿明');
      const { call, fetcher } = setup(() => new Promise<Response>(() => {}));
      const requests = await Promise.all([1, 2, 3].map(() => call(token('7', '小明', 0))));
      expect(requests.map((r) => r.user?.nickname)).toEqual(['阿明', '阿明', '阿明']);
      await call(token('7', '小明', 0));
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(await row('7')).toEqual({ nickname: '阿明', nicknameRev: 0 });
    });

    it('对齐的回复比改名的回复晚到：不盖掉新昵称', async () => {
      await old('阿明');
      let release!: (res: Response) => void;
      const { call, fetcher } = setup(() => new Promise<Response>((resolve) => (release = resolve)));
      await call(token('7', '小明', 0));
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
      await ds!.query(`UPDATE users SET nickname = '新名', nickname_rev = 2 WHERE id = 7`);
      release(new Response(JSON.stringify({ applied: true, nickname: '阿明', nicknameRev: 1 }), { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await row('7')).toEqual({ nickname: '新名', nicknameRev: 2 });
    });

    it('对齐途中注销：返回结果不写进资料', async () => {
      await old('阿明');
      let release!: (res: Response) => void;
      const { call, fetcher } = setup(() => new Promise<Response>((resolve) => (release = resolve)));
      await call(token('7', '小明', 0));
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
      await ds!.query('UPDATE users SET status = 2, nickname = NULL WHERE id = 7');
      release(new Response(JSON.stringify({ applied: true, nickname: '阿明', nicknameRev: 1 }), { status: 200 }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await row('7')).toEqual({ nickname: null, nicknameRev: 0 });
    });
  });
});
