// 名单里写 "*"：有道云笔记对所有账户开放；各账户连自己的密钥，密钥、选的文件夹、笔记互相看不到。
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import { DataSource } from 'typeorm';
import type { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { startFakeMcp, type FakeMcp } from '../testing/fake-mcp-server';
import { SdkMcpClient } from '../mcp/mcp-client';
import { YoudaoBackend } from '../youdao-notes/youdao.backend';
import { youdaoNotesProvider } from '../youdao-notes/youdao.plugin';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';
import { ConnectionFolderStore } from './note-folders';
import { readNoteAllowedIds } from './notes.config';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
const BASE = '/api/plugins/youdao-notes';

// 假有道：两个账号，各有各的文件夹和笔记，按请求带的密钥分
const ACCOUNTS = {
  'first-youdao-key-000': { folder: { id: 'd1', name: '甲的文件夹' }, saved: [] as string[] },
  'second-youdao-key-00': { folder: { id: 'd2', name: '乙的文件夹' }, saved: [] as string[] },
};
const [KEY_A, KEY_B] = Object.keys(ACCOUNTS) as (keyof typeof ACCOUNTS)[];
const of = (key?: string) => ACCOUNTS[key as keyof typeof ACCOUNTS];
const json = (v: unknown) => ({ text: JSON.stringify(v) });

describe.skipIf(!ds)('有道云笔记：名单里写 "*"', () => {
  let fake: FakeMcp;

  beforeAll(async () => {
    fake = await startFakeMcp({ tools: [
      { name: 'createAnyNote', args: { title: z.string(), content: z.string(), type: z.string().optional(), parentId: z.string().optional() },
        handle: (a, key) => { of(key).saved.push(String(a.content)); return json({ fileId: 'n1', path: a.parentId ? of(key).folder.name : '' }); } },
      { name: 'getRecentFavoriteNotes', args: { limit: z.number().optional() },
        handle: (_a, key) => json(of(key).saved.map((content, i) => ({ fileId: `r${i}`, title: content, content }))) },
      { name: 'listNotes', args: { parentId: z.string(), lastId: z.string().optional() },
        handle: (a, key) => json({ entries: a.parentId === '0' && !a.lastId ? [{ ...of(key).folder, dir: true }] : [] }) },
    ] });
  });
  beforeEach(() => { for (const a of Object.values(ACCOUNTS)) a.saved.length = 0; });
  afterAll(async () => {
    await fake?.close();
    await destroyTestDataSource(ds);
  });

  async function start(list: (first: string) => unknown[]) {
    const users = await resetPluginsDb(ds!);
    const config = { get: () => list(users[0]) } as unknown as ConfigService;
    const provider = youdaoNotesProvider(
      new YoudaoBackend(new SdkMcpClient(), fake.sseUrl), readNoteAllowedIds(config, 'youdao_notes'), new ConnectionFolderStore(ds!));
    const ctx = await createPluginsApp(ds!, [provider], [{ provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto }]);
    const as = (user: string) => {
      const auth = { Authorization: `Bearer ${ctx.tokenFor(user)}` };
      return {
        get: (path: string) => request(ctx.baseUrl).get(path).set(auth),
        post: (path: string, body?: object) => request(ctx.baseUrl).post(path).set(auth).send(body),
        delete: (path: string) => request(ctx.baseUrl).delete(path).set(auth),
      };
    };
    return { ctx, users, as };
  }
  const listed = async (res: request.Test) => (await res.expect(200)).body.find((p: { id: string }) => p.id === 'youdao-notes');

  it('别的账户在还没安装里看得到、能装、能连自己的密钥', async () => {
    const { ctx, users: [, second], as } = await start(() => ['*']);
    try {
      expect(await listed(as(second).get('/api/plugins'))).toMatchObject({ installed: false, connection: 'none' });
      await as(second).post(`${BASE}/installation`).expect(200);
      await as(second).post(`${BASE}/connection/key`, { key: KEY_B }).expect(200);
      expect(await listed(as(second).get('/api/plugins'))).toMatchObject({ installed: true, connection: 'connected' });
    } finally {
      await ctx.app.close();
    }
  });

  // 开放以后看步骤的是陌生人：用微信、邮箱注册的有道账号可能没绑手机号，第一步就得说
  it.each([['zh', '绑定手机号'], ['en', 'link a phone number']])('取密钥的步骤先说要绑手机号（%s）', async (lang, words) => {
    const { ctx, users: [, second], as } = await start(() => ['*']);
    try {
      const res = await as(second).get(BASE).set('Accept-Language', lang).expect(200);
      expect(res.body.keyGuide.steps[0]).toContain(words);
    } finally {
      await ctx.app.close();
    }
  });

  it('对照：名单里只写了编号时，别的账户看不到，装和连都是 404', async () => {
    const { ctx, users: [first, second], as } = await start(id => [id]);
    try {
      expect(await listed(as(first).get('/api/plugins'))).toBeDefined();
      expect(await listed(as(second).get('/api/plugins'))).toBeUndefined();
      await as(second).get(BASE).expect(404);
      await as(second).post(`${BASE}/installation`).expect(404);
      await as(second).post(`${BASE}/connection/key`, { key: KEY_B }).expect(404);
    } finally {
      await ctx.app.close();
    }
  });

  it('两个账户各连各的：密钥、选的文件夹、笔记互相看不到', async () => {
    const { ctx, users: [first, second], as } = await start(() => ['*']);
    try {
      for (const [user, key] of [[first, KEY_A], [second, KEY_B]]) {
        await as(user).post(`${BASE}/installation`).expect(200);
        await as(user).post(`${BASE}/connection/key`, { key }).expect(200);
      }
      const rows: Array<{ user_id: string; access_token_enc: string }> =
        await ds!.query('SELECT user_id, access_token_enc FROM plugin_connections ORDER BY user_id');
      expect(rows.map(r => [String(r.user_id), crypto.decrypt(r.access_token_enc)])).toEqual([[first, KEY_A], [second, KEY_B]]);

      const act = async (user: string, body: object) => (await as(user).post(`${BASE}/actions`, body).expect(200)).body;
      const page = async (user: string) => JSON.stringify((await as(user).get(`${BASE}/page`).expect(200)).body);

      // 甲选了文件夹，乙仍然是默认的
      const top = await act(first, { action: 'folder_open' });
      const card = top.page.blocks.find((b: { type: string }) => b.type === 'card_list').items[0];
      await act(first, { action: 'folder_pick', payload: card.action.payload });
      expect(await page(first)).toContain('记到：甲的文件夹');
      expect(await page(second)).toContain('记到：收藏笔记');
      expect(JSON.stringify(await act(second, { action: 'folder_open' }))).not.toContain('甲的文件夹');

      await act(second, { action: 'add_note', text: '只属于乙的一条' });
      expect(await page(second)).toContain('只属于乙的一条');
      expect(await page(first)).not.toContain('只属于乙的一条');
      expect(ACCOUNTS[KEY_A].saved).toEqual([]);
      expect(ACCOUNTS[KEY_B].saved).toEqual(['只属于乙的一条']);

      // 乙断开，不动甲的
      await as(second).delete(`${BASE}/connection`).expect(200);
      expect(await page(first)).toContain('记到：甲的文件夹');
    } finally {
      await ctx.app.close();
    }
  });
});
