import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { jwks, KID, loginKeys, LOGIN_URL, newKeyPair, sessionConfig, signToken } from '../../testing/session';
import { TokenVerifier } from '../../session/token-verifier';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { OwnerTodoController } from './owner-todo.controller';
import { OwnerTokenGuard } from '../../owner/owner-token.guard';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

let ctx: Awaited<ReturnType<typeof createPluginsApp>> | undefined;
let author: string;
let other: string;
let boss: string;

beforeEach(async () => {
  if (!ds) return;
  [author, other] = await resetPluginsDb(ds);
  const rows = await ds.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id');
  boss = String(rows[0].id);
  ctx = await createPluginsApp(ds, [], [{ provide: TokenVerifier, useFactory: () => new TokenVerifier(sessionConfig(), jwks) }], {
    reviewers: [boss],
  }, [OwnerTodoController]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await ctx?.app.close();
  ctx = undefined;
});

const ownerToken = (sub = boss, opts: Parameters<typeof signToken>[1] = {}, claims: Record<string, unknown> = {}) =>
  signToken({ sub, type: 'owner.query', ...claims }, { audience: 'mysecretary-owner', expiresIn: 60, ...opts });
const todo = (token?: string) =>
  request(ctx!.baseUrl).get('/api/internal/owner/todo').set(token ? { Authorization: `Bearer ${token}` } : {});

interface Row {
  id: string; name: string; state?: 'new' | 'listed' | 'delisted'; live?: boolean;
  pending?: { at: string; author: string | null }; authorName?: string;
}
async function plugin(row: Row): Promise<void> {
  const secret = JSON.stringify({ secret: '包里的内容' });
  await ds!.query(
    `INSERT INTO market_plugins (id, author_id, source_id, kind, state, name, icon, package, author_name, pending_package, pending_author_name, submitted_at)
     VALUES ($1, $2, $1, 'recipe', $3, $4, '{"glyph":"跑","color":"#2563EB"}', $5, $6, $7, $8, $9)`,
    [row.id, author, row.state ?? 'new', row.name, row.live ? secret : null, row.authorName ?? null,
      row.pending ? secret : null, row.pending?.author ?? null, row.pending?.at ?? null],
  );
}
const report = (userId: string, id: string, at: string) =>
  ds!.query(`INSERT INTO market_reports (user_id, market_id, text, created_at) VALUES ($1, $2, '反映的内容', $3)`, [userId, id, at]);

describe.skipIf(!ds)('GET /internal/owner/todo', () => {
  it('什么都没有：四个字段都是空的，不缓存', async () => {
    const res = await todo(ownerToken());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ plugins: [], pluginsTotal: 0, reports: [], reportsTotal: 0 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('等审核的早的在前，被反映的最近一条晚的在前；只有约定的字段', async () => {
    await plugin({ id: 'm-update', name: '跑步', state: 'listed', live: true, authorName: '旧名', pending: { at: '2027-01-01T02:00:00Z', author: '老王' } });
    await plugin({ id: 'm-new', name: '喝水', pending: { at: '2027-01-01T01:00:00Z', author: null } });
    await plugin({ id: 'm-again', name: '早起', state: 'delisted', live: true, pending: { at: '2027-01-01T03:00:00Z', author: '老李' } });
    await plugin({ id: 'm-two', name: '读书', state: 'listed', live: true });
    await plugin({ id: 'm-one', name: '记账', state: 'listed', live: true });
    await report(other, 'm-two', '2027-01-01T04:00:00Z');
    await report(author, 'm-two', '2027-01-01T06:00:00Z');
    await report(other, 'm-one', '2027-01-01T05:00:00Z');

    const res = await todo(ownerToken());

    expect(res.body).toEqual({
      plugins: [
        { name: '喝水', authorName: null, submittedAt: '2027-01-01T01:00:00.000Z', isUpdate: false },
        { name: '跑步', authorName: '老王', submittedAt: '2027-01-01T02:00:00.000Z', isUpdate: true },
        { name: '早起', authorName: '老李', submittedAt: '2027-01-01T03:00:00.000Z', isUpdate: false },
      ],
      pluginsTotal: 3,
      reports: [
        { name: '读书', count: 2, latestAt: '2027-01-01T06:00:00.000Z' },
        { name: '记账', count: 1, latestAt: '2027-01-01T05:00:00.000Z' },
      ],
      reportsTotal: 2,
    });
    expect(res.text).not.toMatch(/m-|包里的内容|反映的内容/);
  });

  it('各最多 50 条，总数照实给', async () => {
    for (let i = 0; i < 51; i++) {
      const id = `m-p${i}`;
      await plugin({ id, name: `插件${i}`, state: 'listed', live: true, pending: { at: new Date(Date.UTC(2027, 0, 1, 0, i)).toISOString(), author: '甲' } });
      await report(other, id, new Date(Date.UTC(2027, 0, 1, 0, i)).toISOString());
    }

    const { body } = await todo(ownerToken());

    expect([body.plugins.length, body.pluginsTotal, body.reports.length, body.reportsTotal]).toEqual([50, 51, 50, 51]);
    expect(body.plugins[0].name).toBe('插件0');
    expect(body.reports[0].name).toBe('插件50');
  });

  it('测试账户的反映不算', async () => {
    await ds!.query(`INSERT INTO users (id, nickname, is_test) VALUES (0, '测试账户', true) ON CONFLICT (id) DO NOTHING`);
    await plugin({ id: 'm-only', name: '只有测试', state: 'listed', live: true });
    await plugin({ id: 'm-both', name: '两个都有', state: 'listed', live: true });
    await report('0', 'm-only', '2027-01-01T05:00:00Z');
    await report(other, 'm-both', '2027-01-01T04:00:00Z');
    await report('0', 'm-both', '2027-01-01T06:00:00Z');

    const { body } = await todo(ownerToken());

    expect(body.reports).toEqual([{ name: '两个都有', count: 1, latestAt: '2027-01-01T04:00:00.000Z' }]);
    expect(body.reportsTotal).toBe(1);
  });

  it('令牌不对：401', async () => {
    const noExp = new JwtService().sign(
      { sub: boss, type: 'owner.query' },
      { privateKey: loginKeys.privatePem, algorithm: 'RS256', keyid: KID, issuer: LOGIN_URL, audience: 'mysecretary-owner' },
    );
    const cases: Record<string, string | undefined> = {
      没带: undefined,
      受众不对: ownerToken(boss, { audience: 'blog-owner' }),
      类型不对: ownerToken(boss, {}, { type: 'account.deleted' }),
      没有类型: ownerToken(boss, {}, { type: undefined }),
      过期: ownerToken(boss, { expiresIn: -60 }),
      没有过期时间: noExp,
      别人签的: ownerToken(boss, { privatePem: newKeyPair().privatePem }),
      签发方不对: ownerToken(boss, { issuer: 'https://evil.test' }),
      访问令牌: signToken({ sub: boss }),
      注销通知令牌: signToken({ sub: boss, type: 'account.deleted', jti: 'e' }, { audience: 'mysecretary-events' }),
    };

    for (const [name, token] of Object.entries(cases)) expect((await todo(token)).status, name).toBe(401);
  });

  it('只带 Cookie：401', async () => {
    const res = await request(ctx!.baseUrl).get('/api/internal/owner/todo').set({ Cookie: `cx_access=${ownerToken()}` });

    expect(res.status).toBe(401);
  });

  it('主体不在审核人名单：403；取不到公钥：503', async () => {
    expect((await todo(ownerToken(other))).status).toBe(403);
    expect((await todo(ownerToken('0'))).status).toBe(403);

    await ctx!.app.close();
    ctx = await createPluginsApp(ds!, [], [{
      provide: TokenVerifier, useFactory: () => new TokenVerifier(sessionConfig(), async () => { throw new Error('down'); }),
    }], { reviewers: [boss] }, [OwnerTodoController]);
    expect((await todo(ownerToken())).status).toBe(503);
  });

  it('没配置审核人：403', async () => {
    await ctx!.app.close();
    ctx = await createPluginsApp(ds!, [], [{ provide: TokenVerifier, useFactory: () => new TokenVerifier(sessionConfig(), jwks) }], {}, [OwnerTodoController]);

    expect((await todo(ownerToken())).status).toBe(403);
  });

  it('日志里没有令牌、插件名和反映内容', async () => {
    await plugin({ id: 'm-log', name: '不进日志的名字', state: 'listed', live: true });
    await report(other, 'm-log', '2027-01-01T05:00:00Z');
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(JSON.stringify(args)); });
    }
    const token = ownerToken();

    expect((await todo(token)).status).toBe(200);
    await todo(ownerToken(other));

    expect(logged.join('\n')).not.toMatch(new RegExp(`${token}|不进日志的名字|反映的内容`));
  });
});
