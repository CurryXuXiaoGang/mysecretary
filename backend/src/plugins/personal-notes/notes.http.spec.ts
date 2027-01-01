// 接口走一遍：连接 → 打开插件页 → 记一条
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { startFakeMcp, type FakeMcp } from '../testing/fake-mcp-server';
import { SdkMcpClient } from '../mcp/mcp-client';
import { YoudaoBackend } from '../youdao-notes/youdao.backend';
import { ConnectionFolderStore } from './note-folders';
import { youdaoNotesProvider } from '../youdao-notes/youdao.plugin';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';

vi.setConfig({ testTimeout: 30_000 });

const KEY = 'good-youdao-key-000';
const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('有道云笔记：连接、打开插件页、记一条', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let fake: FakeMcp;
  let userId: string;
  const saved: Array<Record<string, unknown>> = [];

  beforeAll(async () => {
    fake = await startFakeMcp({ key: KEY, tools: [
      { name: 'saveAnyNote', args: { title: z.string(), type: z.string(), content: z.string() }, handle: (a) => { saved.push(a); return { text: '{"fileId":"f"}' }; } },
      { name: 'getRecentFavoriteNotes', args: { limit: z.number().optional() }, handle: () => ({ text: '[]' }) },
      { name: 'listNotes', args: { parentId: z.string(), lastId: z.string().optional() }, handle: (a) => ({ text: JSON.stringify({ entries: a.parentId === '0' && !a.lastId ? [{ id: 'd1', name: '工作', dir: true }] : [] }) }) },
    ] });
    [userId] = await resetPluginsDb(ds!);
    const provider = youdaoNotesProvider(new YoudaoBackend(new SdkMcpClient(), fake.sseUrl), [userId], new ConnectionFolderStore(ds!));
    const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
    ctx = await createPluginsApp(ds!, [provider], [{ provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto }]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await fake?.close();
    await destroyTestDataSource(ds);
  });

  it('走通', async () => {
    const auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
    const base = '/api/plugins/youdao-notes';
    await request(ctx.baseUrl).post(`${base}/installation`).set(auth).expect(200);
    const before = await request(ctx.baseUrl).get(`${base}/page`).set(auth).expect(200);
    expect(before.body.blocks[1].buttons[0].action.id).toBe('app:open_detail');

    const bad = await request(ctx.baseUrl).post(`${base}/connection/key`).set(auth).send({ key: 'wrong-key-000000' });
    expect(bad.status).toBe(400);
    const res = await request(ctx.baseUrl).post(`${base}/connection/key`).set(auth).send({ key: KEY }).expect(200);
    expect(JSON.stringify(res.body)).not.toContain(KEY);

    const page = await request(ctx.baseUrl).get(`${base}/page`).set(auth).expect(200);
    expect(page.body.blocks[0].text).toBe('记到：收藏笔记');

    const done = await request(ctx.baseUrl).post(`${base}/actions`).set(auth).send({ action: 'add_note', text: '周五交报告' }).expect(200);
    expect(done.body.toast).toBe('已记到有道云笔记');
    expect(saved).toEqual([{ title: '周五交报告.md', type: 'md', content: '周五交报告' }]);
    expect(JSON.stringify(done.body)).not.toContain(KEY);
  });

  it('选文件夹：存在连接那一行上，断开就没了', async () => {
    const auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
    const base = '/api/plugins/youdao-notes';
    const act = (action: string, payload?: object) => request(ctx.baseUrl).post(`${base}/actions`).set(auth).send({ action, payload }).expect(200);
    const top = await act('folder_open');
    const card = top.body.page.blocks.find((b: any) => b.type === 'card_list').items[0];
    const done = await act('folder_pick', card.action.payload);
    expect(done.body.page.blocks[0].text).toBe('记到：工作');
    const rows = () => ds!.query('SELECT folder_id, folder_name FROM plugin_connections');
    expect(await rows()).toEqual([{ folder_id: 'd1', folder_name: '工作' }]);
    // 换密钥（这里是同一个账号）：打得开就留着
    await request(ctx.baseUrl).post(`${base}/connection/key`).set(auth).send({ key: KEY }).expect(200);
    expect(await rows()).toEqual([{ folder_id: 'd1', folder_name: '工作' }]);
    await request(ctx.baseUrl).delete(`${base}/connection`).set(auth).expect(200);
    expect(await rows()).toEqual([]);
  });
});
