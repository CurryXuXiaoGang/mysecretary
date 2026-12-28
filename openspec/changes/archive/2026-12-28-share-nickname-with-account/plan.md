# 秘书和账号共用昵称 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development，每个任务用 superpowers:test-driven-development，先红后绿。

**Goal:** 秘书存账号昵称的副本：跟着令牌里更高的修改次数走，改昵称先经过登录服务。

**Architecture:** 新文件 `backend/src/session/nickname-sync.ts` 负责调登录服务和条件写入；`SessionService.resolve` 改为返回 `{ user, account? }`；`UsersController` 用 `account` 决定能不能外调。

**Tech Stack:** NestJS、TypeORM + PostgreSQL、vitest、supertest。

**Spec:** 同目录的 `specs/auth/local-profile/spec.md`、`specs/user/profile-settings/spec.md`、`design.md`。

## Global Constraints

- 只改 `backend/`、`openspec/`、`docs/`、`deploy/README.md`。`web/`、`frontend/`、`deploy/cfn/` 不改。接口的请求和响应形状不变。
- 命令都在 `backend/` 下跑：测试 `./node_modules/.bin/vitest run <文件>`（不要用 `npx vitest`），类型 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`，检查 `npm run lint`（基线有 12 条 warning，不许增加）。
- 全量测试基线：144 个文件通过、1 个跳过；2665 条通过、1 条跳过。
- 日志不打昵称和令牌。测试不许访问真实网络。
- 面向用户的文案中英文一起写进 `src/i18n/messages.ts`。注释和测试名用中文。
- 只做本地提交，不 push。提交信息末尾加一行 `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`。

---

### Task 1: 迁移、实体、`NicknameSync`（tasks.md 1.1、1.2）

**Files:**
- Create: `backend/migrations/2026-12-29-nickname-rev.sql`、`backend/src/users/nickname-rev.migration.spec.ts`
- Modify: `backend/src/users/entities/user.entity.ts`
- Create: `backend/src/session/nickname-sync.ts`、`backend/src/session/nickname-sync.spec.ts`

**Interfaces (Produces):**

```ts
export type NicknameFetch = (url: string, init: RequestInit) => Promise<Response>;
export const NICKNAME_FETCH: unique symbol;
export interface SyncedNickname { applied: boolean; nickname: string; nicknameRev: number }
export class NicknameRejected extends Error { readonly body: unknown }   // 登录服务返回 400
export class NicknameUnavailable extends Error {}                        // 其他一切失败
export function parseNicknameRev(raw: unknown): number | undefined;
class NicknameSync {
  constructor(config: ConfigService, dataSource: DataSource, fetcher?: NicknameFetch);
  push(token: string, nickname: string): Promise<SyncedNickname>;           // 5 秒，不带 ifRev
  align(userId: string, token: string, nickname: string): Promise<void>;    // 2 秒，带 ifRev: 0，从不抛错
  adopt(userId: string, nickname: string, rev: number): Promise<void>;      // 只在库里次数更小时写；令牌和登录服务返回值都用它
  fillEmpty(userId: string, nickname: string): Promise<void>;               // 次数 0 且昵称为空时写
  saveLocal(userId: string, nickname: string): Promise<void>;               // 只要求资料正常（测试账户也写）
}
```

`User` 实体新增 `nicknameRev: number`（列 `nickname_rev`，`int`，默认 0）。

- [ ] **Step 1: 迁移测试**（照 `src/users/user-avatars.migration.spec.ts` 的写法）

```ts
import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';

const FILE = '2026-12-29-nickname-rev.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, nickname varchar(64))');
    await ds!.query(`INSERT INTO users (nickname) VALUES ('阿明')`);
  });

  const rows = () => ds!.query('SELECT nickname, nickname_rev FROM users');

  it('老资料次数是 0，昵称不变', async () => {
    await ds!.query(sql());
    expect(await rows()).toEqual([{ nickname: '阿明', nickname_rev: 0 }]);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET nickname_rev = 3');
    await ds!.query(sql());
    expect(await rows()).toEqual([{ nickname: '阿明', nickname_rev: 3 }]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
```

跑，预期失败（文件不存在）。然后建迁移：

```sql
-- 昵称和 curryxu.com 账号共用：记下这份昵称副本对应账号的第几次修改。可重复执行。
ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname_rev integer NOT NULL DEFAULT 0;
```

实体，放在 `nickname` 下面：

```ts
  // 这份昵称对应账号的第几次修改（令牌里的 nickname_rev）；只增不减
  @Column({ name: 'nickname_rev', type: 'int', default: 0 })
  nicknameRev: number;
```

同时把 `nickname` 上面的注释改成：`// 账号昵称的副本，以登录服务为准（见 session/nickname-sync.ts）；可以为 NULL`。

- [ ] **Step 2: `nickname-sync.spec.ts`**

```ts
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

  it('adopt 只往大写；saveSynced 允许相等；fillEmpty 只填空的；saveLocal 只要求资料正常', async () => {
    const s = sync(ok('x', 1));
    await seed('1', { nicknameRev: 2 });
    await s.adopt('1', '旧', 1);
    await s.adopt('1', '旧', 2);
    await s.saveSynced('1', '旧', 1);
    await s.fillEmpty('1', '旧');
    expect(await row('1')).toEqual({ nickname: '阿明', nicknameRev: 2 });
    await s.saveSynced('1', '同次', 2);
    expect(await row('1')).toEqual({ nickname: '同次', nicknameRev: 2 });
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
      await s.saveSynced(id, '小红', 5);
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
```

跑，预期失败（模块不存在）。

- [ ] **Step 3: 实现 `nickname-sync.ts`**

```ts
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { currentLanguage } from '../i18n/language-context';
import { parseProfileName } from '../users/profile-name';
import { loginUrl } from './auth-urls';

export type NicknameFetch = (url: string, init: RequestInit) => Promise<Response>;
export const NICKNAME_FETCH = Symbol('NICKNAME_FETCH');

export interface SyncedNickname {
  applied: boolean;
  nickname: string;
  nicknameRev: number;
}

// 登录服务说昵称不合规（400）；body 原样回给客户端
export class NicknameRejected extends Error {
  constructor(readonly body: unknown) {
    super('nickname rejected');
  }
}

// 其他一切失败：超时、连不上、别的状态码、看不懂的响应。消息里不放昵称和令牌
export class NicknameUnavailable extends Error {}

const SAVE_TIMEOUT_MS = 5_000;
const ALIGN_TIMEOUT_MS = 2_000;
const ALIGN_RETRY_MS = 60_000;
const MAX_REV = 2_147_483_647;

// 令牌和响应里的修改次数。没有这一项（旧版登录服务）和 0 是两回事
export function parseNicknameRev(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= MAX_REV ? raw : undefined;
}

// 昵称以登录服务为准，秘书存一份副本。所有写入都要求资料正常，注销过的写不回昵称
@Injectable()
export class NicknameSync {
  private readonly logger = new Logger(NicknameSync.name);
  private readonly url: string;
  private readonly fetcher: NicknameFetch;
  // 每个人下次允许对齐的时间。只在本进程内：发版时两个任务各调一次也无害（ifRev: 0）
  private readonly nextAlignAt = new Map<string, number>();

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    @Optional() @Inject(NICKNAME_FETCH) fetcher?: NicknameFetch,
  ) {
    this.url = `${loginUrl(config)}/api/auth/nickname/sync`;
    this.fetcher = fetcher ?? ((url, init) => fetch(url, init));
  }

  push(token: string, nickname: string): Promise<SyncedNickname> {
    return this.call(token, { nickname }, SAVE_TIMEOUT_MS);
  }

  // 上线前两边不一样的人，以秘书的为准。调用方不等它
  async align(userId: string, token: string, nickname: string): Promise<void> {
    if (Date.now() < (this.nextAlignAt.get(userId) ?? 0)) return;
    this.nextAlignAt.set(userId, Date.now() + ALIGN_RETRY_MS);
    try {
      const synced = await this.call(token, { nickname, ifRev: 0 }, ALIGN_TIMEOUT_MS);
      await this.saveSynced(userId, synced.nickname, synced.nicknameRev);
    } catch (err) {
      const rejected = err instanceof NicknameRejected;
      this.nextAlignAt.set(userId, rejected ? Infinity : Date.now() + ALIGN_RETRY_MS);
      this.logger.warn(`对齐昵称失败 user=${userId}：${(err as Error).message}`);
    }
  }

  adopt(userId: string, nickname: string, rev: number): Promise<void> {
    return this.write(userId, nickname, rev, 'AND is_test = false AND nickname_rev < $3');
  }

  // 允许相等：昵称和原来一样时返回的次数可能不变
  saveSynced(userId: string, nickname: string, rev: number): Promise<void> {
    return this.write(userId, nickname, rev, 'AND is_test = false AND nickname_rev <= $3');
  }

  fillEmpty(userId: string, nickname: string): Promise<void> {
    return this.write(userId, nickname, 0, 'AND is_test = false AND nickname_rev = $3 AND nickname IS NULL');
  }

  // 只存秘书：测试账户，以及登录服务还是旧版时
  async saveLocal(userId: string, nickname: string): Promise<void> {
    await this.dataSource.query('UPDATE users SET nickname = $2, updated_at = now() WHERE id = $1 AND status = 1', [userId, nickname]);
  }

  // condition 是上面几个固定的字符串，不含外来值
  private async write(userId: string, nickname: string, rev: number, condition: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE users SET nickname = $2, nickname_rev = $3, updated_at = now() WHERE id = $1 AND status = 1 ${condition}`,
      [userId, nickname, rev],
    );
  }

  private async call(token: string, body: { nickname: string; ifRev?: number }, timeoutMs: number): Promise<SyncedNickname> {
    let status: number;
    let data: unknown;
    try {
      const res = await this.fetcher(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': currentLanguage() },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      status = res.status;
      data = await res.json().catch(() => null);
    } catch (err) {
      throw new NicknameUnavailable((err as Error).name);
    }
    if (status === 400) throw new NicknameRejected(data);
    if (status < 200 || status >= 300) throw new NicknameUnavailable(`HTTP ${status}`);
    const { applied, nickname, nicknameRev } = (data ?? {}) as Record<string, unknown>;
    const name = parseProfileName(nickname);
    const rev = parseNicknameRev(nicknameRev);
    if (typeof applied !== 'boolean' || name === null || rev === undefined) throw new NicknameUnavailable('bad response');
    return { applied, nickname: name, nicknameRev: rev };
  }
}
```

- [ ] **Step 4:** 跑 `./node_modules/.bin/vitest run src/session/nickname-sync.spec.ts src/users/nickname-rev.migration.spec.ts`、`tsc`、`npm run lint`，全部通过。
- [ ] **Step 5:** 提交 `昵称修改次数的列和同步模块`。

---

### Task 2: 会话解析（tasks.md 2.1、2.2）

**Files:**
- Modify: `backend/src/session/session.service.ts`、`session.module.ts`、`token-verifier.ts`
- Modify: `backend/src/common/guards/jwt-auth.guard.ts`、`backend/src/voice/voice-auth.ts`、`voice-auth.spec.ts`（只改假实现的返回形状）
- Modify: `backend/src/testing/session.ts`
- Create: `backend/src/session/session.nickname.spec.ts`

**Interfaces:**
- Consumes: Task 1 的 `NicknameSync`、`parseNicknameRev`、`NicknameFetch`。
- Produces:

```ts
// session.service.ts
export interface AccountRef { token: string; nicknameRev: number }
export interface Session { user: User; account?: AccountRef }   // account 只在「当前账户就是令牌本人且令牌带 nickname_rev」时有
resolve(token: string, testHeader?: string): Promise<Session>
// 守卫：request.user = user; request.account = account
// testing/session.ts
testNicknameSync(ds: DataSource, fetcher?: NicknameFetch): NicknameSync   // 默认的 fetcher 直接拒绝
TestSessionOptions.nicknames?: NicknameSync                                // testSession 用它
```

- [ ] **Step 1: 测试辅助**（`testing/session.ts`）

```ts
export const testNicknameSync = (ds: DataSource, fetcher: NicknameFetch = async () => Promise.reject(new Error('测试里没有登录服务'))) =>
  new NicknameSync(sessionConfig(), ds, fetcher);
```

`TestSessionOptions` 加 `nicknames?: NicknameSync;`，`testSession` 里给 `SessionService` 传第五个参数 `opts.nicknames ?? testNicknameSync(ds)`。

- [ ] **Step 2: `session.nickname.spec.ts`**（走真登录守卫）

```ts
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
    expect(await new VoiceAuth(session).authenticate(`Bearer ${token('7', '小红', 2)}`)).toEqual({ userId: '7' });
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
```

跑，预期失败（`account` 为 undefined、昵称没更新等）。记下红的输出。

- [ ] **Step 3: 实现**

`token-verifier.ts` 的 `TokenClaims` 加 `nickname_rev?: number;`。

`session.service.ts`：

```ts
export interface AccountRef {
  token: string;
  nicknameRev: number;
}

export interface Session {
  user: User;
  // 当前账户就是令牌本人、且令牌带 nickname_rev 时才有：只有这时能拿这个令牌去登录服务改昵称
  account?: AccountRef;
}
```

构造函数加 `private readonly nicknames: NicknameSync,`。`resolve` 返回 `Promise<Session>`；建资料改为 `this.createProfile(claims.sub, claims.nickname, nicknameRev ?? 0)`（`const nicknameRev = parseNicknameRev(claims.nickname_rev);` 放在读资料之前），插入语句改为：

```ts
        'INSERT INTO users (id, nickname, nickname_rev, language) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING RETURNING id',
        [id, parseProfileName(nickname), nicknameRev, currentLanguage()],
```

状态检查之后：

```ts
    if (nicknameRev !== undefined) user = await this.followNickname(user, token, claims.nickname, nicknameRev);

    if (testHeader !== '1') return { user, account: nicknameRev === undefined ? undefined : { token, nicknameRev } };
    if (!this.testAccountOwners.includes(user.id)) throw this.testForbidden();
    const test = await users.findOne({ where: { isTest: true } });
    if (!test) throw this.testForbidden();
    return { user: test };
```

新方法：

```ts
  // 昵称以账号为准：次数更大的令牌才能改这份副本。只作用于令牌本人的资料
  private async followNickname(user: User, token: string, claim: unknown, rev: number): Promise<User> {
    const name = parseProfileName(claim);
    if (rev > user.nicknameRev && name !== null) {
      await this.nicknames.adopt(user.id, name, rev);
    } else if (rev === 0 && user.nicknameRev === 0 && !user.nickname && name !== null) {
      await this.nicknames.fillEmpty(user.id, name);
    } else {
      // 上线前两边不一样：以秘书的为准。不等它，原请求不受影响
      if (rev === 0 && user.nicknameRev === 0 && user.nickname && user.nickname !== name) {
        void this.nicknames.align(user.id, token, user.nickname);
      }
      return user;
    }
    // 没抢到写入的并发请求也要看到新值
    return this.dataSource.getRepository(User).findOneByOrFail({ id: user.id });
  }
```

`session.module.ts`：providers 和 exports 都加 `NicknameSync`。
守卫：`const { user, account } = await ...; request.user = user; request.account = account;`。
语音：`return { userId: (await this.session.resolve(...)).user.id };`；`voice-auth.spec.ts` 的假实现改返回 `{ user: { id: '7' } }`（`authWith` 的类型同步改），断言不改。

- [ ] **Step 4:** 跑 `./node_modules/.bin/vitest run src/session src/common src/voice src/users src/test-account`、`tsc`、`npm run lint`，全部通过。
- [ ] **Step 5:** 提交 `会话解析：昵称跟着账号，上线前不一致的以秘书为准`。

---

### Task 3: 保存昵称先经过登录服务（tasks.md 3.1）

**Files:**
- Modify: `backend/src/users/users.controller.ts`、`users.service.ts`、`backend/src/common/decorators/current-user.decorator.ts`、`backend/src/i18n/messages.ts`
- Modify（只加一个 provider，不改断言）: `src/users/users.profile-names.http.spec.ts`、`users.habit.http.spec.ts`、`account-events.http.spec.ts`、`src/test-account/test-account.http.spec.ts`：`{ provide: NicknameSync, useValue: testNicknameSync(ds!) }`
- Create: `backend/src/users/users.nickname.http.spec.ts`

**Interfaces:**
- Consumes: `NicknameSync.push/adopt/saveLocal`、`NicknameRejected`、`NicknameUnavailable`、`AccountRef`、`request.account`、`testGuardProvider(ds, { nicknames, owners })`。
- Produces: `CurrentAccount` 参数装饰器；`UsersController` 构造函数 `(usersService, nicknames, testAccountOwners?)`。

- [ ] **Step 1: `users.nickname.http.spec.ts`**

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { setupApp } from '../app.setup';
import { NicknameFetch, NicknameSync } from '../session/nickname-sync';
import { PUBLIC_URL, signToken, testGuardProvider, testNicknameSync } from '../testing/session';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User]);

describe.skipIf(!ds)('PATCH /users/me/settings 改昵称以账号为准', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  // 假的登录服务：每条用例换实现
  const fetcher = vi.fn<NicknameFetch>();
  const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
  const ok = (nickname: string, nicknameRev: number) => reply(200, { applied: true, nickname, nicknameRev });

  beforeAll(async () => {
    const nicknames = testNicknameSync(ds!, fetcher);
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        UsersService,
        { provide: NicknameSync, useValue: nicknames },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        testGuardProvider(ds!, { nicknames, owners: ['7'] }),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  const users = () => ds!.getRepository(User);
  const row = async (id = '7') => {
    const u = await users().findOneByOrFail({ id });
    return { nickname: u.nickname, nicknameRev: u.nicknameRev, workStartTime: u.workStartTime };
  };
  beforeEach(async () => {
    fetcher.mockReset();
    await ds!.query('TRUNCATE users CASCADE');
    await users().save(users().create({ id: '7', nickname: '小明', nicknameRev: 1 }));
    await users().save(users().create({ id: '0', isTest: true, nickname: '测试账户' }));
  });

  const account = () => signToken({ sub: '7', nickname: '小明', nickname_rev: 1 });
  const legacy = () => signToken({ sub: '7', nickname: '小明' });
  const patch = (body: object, token = account(), headers: Record<string, string> = {}) =>
    request(baseUrl).patch('/api/users/me/settings').set({ Authorization: `Bearer ${token}`, ...headers }).send(body);
  const unchanged = { nickname: '小明', nicknameRev: 1, workStartTime: '09:00:00' };

  it('两边一起改：发本人令牌，按返回值保存，其他字段照常', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    const token = account();
    const res = await patch({ nickname: ' 小红 ', workStartTime: '10:00' }, token);
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('小红');
    expect(await row()).toEqual({ nickname: '小红', nicknameRev: 2, workStartTime: '10:00:00' });
    const [, init] = fetcher.mock.calls[0];
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${token}` });
    expect(JSON.parse(String(init.body))).toEqual({ nickname: '小红' });
  });

  it('返回的次数不比库里大：不存昵称，仍算成功，其他字段照常', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query(`UPDATE users SET nickname = '更新的', nickname_rev = 3 WHERE id = 7`);
      return ok('小红', 2)();
    });
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('更新的');
    expect(await row()).toEqual({ nickname: '更新的', nicknameRev: 3, workStartTime: '10:00:00' });
  });

  it('改完之后旧令牌访问不让昵称回退', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    await patch({ nickname: '小红' });
    const res = await request(baseUrl).get('/api/users/me').set({ Authorization: `Bearer ${account()}` });
    expect(res.body.nickname).toBe('小红');
  });

  it('网页用 Cookie：用 Cookie 里的令牌以 Bearer 发给登录服务', async () => {
    fetcher.mockImplementation(ok('小红', 2));
    const token = account();
    const res = await request(baseUrl).patch('/api/users/me/settings')
      .set({ Cookie: `cx_access=${token}`, Origin: PUBLIC_URL }).send({ nickname: '小红' });
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls[0][1].headers).toMatchObject({ Authorization: `Bearer ${token}` });
  });

  it('登录服务超时：503，秘书里昵称和同一请求的其他字段都不变', async () => {
    fetcher.mockImplementation(
      (_url, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe('昵称暂时保存不了，请稍后重试');
    expect(await row()).toEqual(unchanged);
  });

  it.each([401, 429, 500])('登录服务返回 %i：503，什么都不改', async (status) => {
    fetcher.mockImplementation(reply(status, {}));
    const res = await patch({ nickname: '小红', workStartTime: '10:00' }, account(), { 'Accept-Language': 'en' });
    expect(res.status).toBe(503);
    expect(res.body.message).toBe("Couldn't save your nickname. Please try again later.");
    expect(await row()).toEqual(unchanged);
  });

  it('登录服务返回 400：原样返回，什么都不改', async () => {
    const body = { statusCode: 400, message: '账号说不行' };
    fetcher.mockImplementation(reply(400, body));
    const res = await patch({ nickname: '小红', workStartTime: '10:00' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(body);
    expect(await row()).toEqual(unchanged);
  });

  it('秘书的规则先挡住，不外调', async () => {
    expect((await patch({ nickname: '   ' })).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('旧版登录服务（令牌没有 nickname_rev）：只存秘书', async () => {
    const res = await patch({ nickname: '小红' }, legacy());
    expect(res.status).toBe(200);
    expect(await row()).toMatchObject({ nickname: '小红', nicknameRev: 1 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('测试账户改昵称：只改测试账户，一次都不外调', async () => {
    const res = await patch({ nickname: '小红' }, account(), { 'X-Test-Account': '1' });
    expect(res.status).toBe(200);
    expect(res.body.user.nickname).toBe('小红');
    expect((await row('0')).nickname).toBe('小红');
    expect(await row()).toEqual(unchanged);
    expect(fetcher).toHaveBeenCalledTimes(0);
  });

  it('不带 nickname 的保存不调登录服务', async () => {
    const res = await patch({ workStartTime: '10:00' });
    expect(res.status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('调登录服务途中账号被注销：昵称不写回', async () => {
    fetcher.mockImplementation(async () => {
      await ds!.query('UPDATE users SET status = 2, nickname = NULL WHERE id = 7');
      return ok('小红', 2)();
    });
    await patch({ nickname: '小红' });
    expect((await row()).nickname).toBeNull();
  });
});
```

跑，预期失败。记下红的输出。

- [ ] **Step 2: 实现**

`current-user.decorator.ts` 追加：

```ts
// 令牌本人的账号（见 SessionService 的 Session.account）；测试账户和旧版登录服务下没有
export const CurrentAccount = createParamDecorator((_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().account);
```

`messages.ts`，放在 `user.nameInvalid` 旁边：

```ts
  'user.nicknameSyncFailed': { zh: '昵称暂时保存不了，请稍后重试', en: "Couldn't save your nickname. Please try again later." },
```

`users.service.ts`：`updateSettings` 里删掉 `nickname` 那一行，参数类型改为 `Omit<UpdateSettingsDto, 'nickname'>`，并只在有字段可改时调 `update`（只改昵称时这里是空对象，TypeORM 不接受空更新）：

```ts
    const patch = { ...原来的展开（不含 nickname） };
    if (Object.keys(patch).length > 0) await this.userRepo.update(userId, patch);
```

`users.controller.ts`：

```ts
  constructor(
    private readonly usersService: UsersService,
    private readonly nicknames: NicknameSync,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  @Patch('me/settings')
  @ApiOperation({ summary: '更新用户设置' })
  async updateSettings(@CurrentUser() user: User, @CurrentAccount() account: AccountRef | undefined, @Body() dto: UpdateSettingsDto) {
    const { nickname, ...rest } = dto;
    // 昵称放在最前面：登录服务不答应时，这次请求什么都不改
    if (nickname !== undefined) await this.saveNickname(user.id, nickname, account);
    const updated = await this.usersService.updateSettings(user.id, rest);
    return { success: true, user: this.profile(updated) };
  }

  private async saveNickname(userId: string, nickname: string, account?: AccountRef): Promise<void> {
    if (!account) return this.nicknames.saveLocal(userId, nickname);
    let synced: SyncedNickname;
    try {
      synced = await this.nicknames.push(account.token, nickname);
    } catch (err) {
      if (err instanceof NicknameRejected) {
        throw new BadRequestException(err.body && typeof err.body === 'object' ? err.body : t('user.nameInvalid'));
      }
      if (!(err instanceof NicknameUnavailable)) throw err;
      this.logger.warn(`改昵称时登录服务不可用 user=${userId}：${err.message}`);
      throw new ServiceUnavailableException(t('user.nicknameSyncFailed'));
    }
    // 次数不比库里大就不存（新令牌已经先带过来了），这次改名仍然算成功
    await this.nicknames.adopt(userId, synced.nickname, synced.nicknameRev);
  }
```

加 `private readonly logger = new Logger(UsersController.name);`。

- [ ] **Step 3:** 跑 `./node_modules/.bin/vitest run src/users src/test-account src/session`、`tsc`、`npm run lint`，全部通过。
- [ ] **Step 4:** 提交 `改昵称先经过登录服务，失败时什么都不改`。

---

### Task 4: 文档（tasks.md 4.1）

**Files:** `openspec/prd.md`、`openspec/arch.md`、`docs/architecture.md`、`docs/database.md`、`deploy/README.md`

内容以 `design.md`、两份增量规格和已实现的代码为准，逐条对照：

- [ ] `openspec/prd.md`「怎么开始」：昵称和 curryxu.com 账号共用，改一处另一处跟着变（登录服务侧上线后生效）。
- [ ] `openspec/arch.md`：第 1 节图里秘书到登录服务的边加「同步昵称」；第 2 节 `session` 模块职责加昵称跟随和对齐；第 5 节登录服务一行加 `POST /api/auth/nickname/sync` 和失败时的行为（改昵称返回 503，对齐静默重试）。
- [ ] `docs/architecture.md`：外部服务表和会话流程同样补上。
- [ ] `docs/database.md`：`users.nickname` 的说明改为账号昵称的副本，加 `nickname_rev` 一行；第 7 节迁移表加 `2026-12-29-nickname-rev.sql`。
- [ ] `deploy/README.md`：「数据库迁移」的表加一行；紧跟着写明上线顺序（秘书 → curryxu 网页 → curryxu 登录服务）和退回顺序（先退登录服务；登录服务没退时不单独退秘书；`nickname_rev` 列保留、不清零）。
- [ ] 提交 `文档：昵称和账号共用`。
