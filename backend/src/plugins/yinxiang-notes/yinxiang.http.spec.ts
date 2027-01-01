// 接口走一遍：连接 → 打开插件页 → 选笔记本 → 记一条 → 断开；名单为空时不存在
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { ConnectionFolderStore } from '../personal-notes/note-folders';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';
import { YinxiangBackend } from './yinxiang.backend';
import { yinxiangNotesProvider } from './yinxiang.plugin';

vi.setConfig({ testTimeout: 30_000 });

const KEY = 'S=s1:U=2:E=3:C=4:P=5:A=en-devtoken:V=2:H=good';
const BASE = '/api/plugins/yinxiang-notes';
const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

const saved: Array<Record<string, unknown>> = [];
const fakeFetch = (async (url: string, init: RequestInit) => {
  const reply = (body: unknown) => new Response(JSON.stringify(body));
  if ((init.headers as Record<string, string>).auth !== KEY) return reply({ status: { code: 8403, msg: 'Invalid authToken' } });
  if (url.endsWith('listNoteBooks')) return reply({ status: { code: 8200 }, data: { noteBookList: [{ guid: 'b1', name: '工作' }] } });
  if (url.endsWith('searchNotesByFilter')) return reply({ status: { code: 1107 } });
  saved.push(JSON.parse(String(init.body)));
  return reply({ code: 0, noteGuid: 'n1' });
}) as unknown as typeof fetch;

describe.skipIf(!ds)('印象笔记：走一遍接口', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let listed: string;
  let other: string;
  const auth = (id = listed) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });
  const http = () => request(ctx.baseUrl);

  beforeAll(async () => {
    [listed, other] = await resetPluginsDb(ds!);
    const provider = yinxiangNotesProvider(new YinxiangBackend(fakeFetch), [listed], new ConnectionFolderStore(ds!));
    const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
    ctx = await createPluginsApp(ds!, [provider], [{ provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto }]);
  });
  afterAll(async () => { await ctx?.app.close(); });

  it('名单外的账户装不了', async () => {
    await http().post(`${BASE}/installation`).set(auth(other)).expect(404);
  });

  it('连接、选笔记本、记一条、断开', async () => {
    await http().post(`${BASE}/installation`).set(auth()).expect(200);
    await http().post(`${BASE}/connection/key`).set(auth()).send({ key: 'S=s1:U=wrong' }).expect(400);
    const res = await http().post(`${BASE}/connection/key`).set(auth()).send({ key: KEY }).expect(200);
    expect(JSON.stringify(res.body)).not.toContain(KEY);
    const rows = () => ds!.query('SELECT access_token_enc, folder_id FROM plugin_connections');
    expect((await rows())[0].access_token_enc).not.toContain('en-devtoken');

    const page = await http().get(`${BASE}/page`).set(auth()).expect(200);
    expect(page.body.blocks[0].text).toBe('记到：默认笔记本');

    const act = (body: object) => http().post(`${BASE}/actions`).set(auth()).send(body).expect(200);
    const top = await act({ action: 'folder_open' });
    const card = top.body.page.blocks.find((b: any) => b.type === 'card_list').items[0];
    await act({ action: card.action.id, payload: card.action.payload });
    expect((await rows())[0].folder_id).toBe('b1');

    const done = await act({ action: 'add_note', text: '周五交报告' });
    expect(done.body.toast).toBe('记到了「工作」');
    expect(saved).toEqual([{ source: 'skill', title: '周五交报告', content: '周五交报告', notebookGuid: 'b1' }]);
    expect(JSON.stringify(done.body)).not.toContain(KEY);

    await http().delete(`${BASE}/connection`).set(auth()).expect(200);
    expect(await rows()).toEqual([]);
  });
});
