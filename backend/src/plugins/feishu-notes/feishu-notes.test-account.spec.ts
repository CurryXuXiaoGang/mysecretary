import { describe, it, expect, vi } from 'vitest';
import { FeishuNotesProvider, TEST_ACCOUNT_NOTE_PREFIX } from './feishu-notes.provider';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { PluginUserContext } from '../plugin.types';

const fakeTarget = { appToken: 'app001', tableId: 'tbl001', tableUrl: 'https://feishu.cn/base/app001?table=tbl001' };
const cfg: FeishuConfig = { appId: 'id', appSecret: 'secret', baseUrl: 'https://open.feishu.cn', scopes: 'offline_access bitable:app', allowedUserIds: ['u1'] };
const TOKEN = 'fake-access-token';

function makeClient(): FeishuClient {
  return {
    addNote: vi.fn().mockResolvedValue({ recordId: 'rec1' }),
    recentNotes: vi.fn().mockResolvedValue([]),
    createNotesBase: vi.fn().mockResolvedValue({ appToken: 'app001', tableId: 'tbl001', url: fakeTarget.tableUrl }),
  } as unknown as FeishuClient;
}
function makeTargets(): FeishuNotesTargets {
  return { get: vi.fn().mockResolvedValue(fakeTarget), save: vi.fn(), deleteFor: vi.fn() } as unknown as FeishuNotesTargets;
}
function makeCtx(over: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now: new Date('2026-12-22T10:00:00Z'),
    account: { status: 'connected', access: { token: vi.fn().mockResolvedValue(TOKEN), invalidate: vi.fn() } },
    ...over,
  };
}
const addNote = (provider: FeishuNotesProvider) => provider.capabilities.find((c) => c.name === 'add_note')!;

describe('飞书笔记：测试账户写的笔记，标题前面加「【测试账户添加】」', () => {
  it('前缀是固定的中文', () => {
    expect(TEST_ACCOUNT_NOTE_PREFIX).toBe('【测试账户添加】');
  });

  it('聊天里记笔记：飞书标题带前缀，内容、标签、来源不动，结果和卡片里的标题与写入一致', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    const { result, card } = await addNote(provider).invoke(makeCtx({ isTestAccount: true }), { content: '记得买牛奶', title: '买牛奶', tags: ['购物'] });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.objectContaining({ appToken: 'app001' }),
      expect.objectContaining({ title: '【测试账户添加】买牛奶', content: '记得买牛奶', tags: ['购物'], source: '聊天' }),
    );
    expect(result).toMatchObject({ saved: true, title: '【测试账户添加】买牛奶' });
    expect(JSON.stringify(card)).toContain('【测试账户添加】买牛奶');
  });

  it('没给标题：前缀加内容前 20 个字，内容列是完整原文', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    const content = '这是一段很长的笔记内容，超过了二十个字，测试默认标题的截断';
    await addNote(provider).invoke(makeCtx({ isTestAccount: true }), { content });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: `【测试账户添加】${content.slice(0, 20)}`, content }),
    );
  });

  it('英文界面前缀不变', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await addNote(provider).invoke(makeCtx({ isTestAccount: true, language: 'en' }), { content: 'Buy milk', title: 'Milk' });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: '【测试账户添加】Milk' }),
    );
  });

  it('普通账户不加前缀', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await addNote(provider).invoke(makeCtx({ isTestAccount: false }), { content: '记得买牛奶', title: '买牛奶' });
    expect(client.addNote).toHaveBeenCalledWith(TOKEN, expect.any(Object), expect.objectContaining({ title: '买牛奶' }));
  });

  it('在插件页添加：标题带前缀，内容是输入的原文，来源是插件页', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), cfg);
    await provider.handleAction(makeCtx({ isTestAccount: true }), { action: 'add_note', text: '周末给爸妈打电话' });
    expect(client.addNote).toHaveBeenCalledWith(
      TOKEN,
      expect.any(Object),
      expect.objectContaining({ title: '【测试账户添加】周末给爸妈打电话', content: '周末给爸妈打电话', source: '插件页' }),
    );
  });
});
