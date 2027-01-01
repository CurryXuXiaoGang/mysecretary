// 选文件夹：插件页、聊天结果、换密钥后的核对
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { youdaoNotesProvider } from '../youdao-notes/youdao.plugin';
import { NoteUnavailableError, type Note, type NoteBackend, type NoteFolder, type Saved } from './note-backend';
import type { FolderStore } from './note-folders';
import { validateActionResult, validateChatCard, validatePage, type PluginPage } from '../plugin-output';
import type { KeyConnector, PluginUserContext } from '../plugin.types';

const KEY = 'secret-key-0123456789';
const WORK = { id: 'd1', name: '工作' };
const note = (i: number): Note => ({ id: `n${i}`, title: `标题${i}`, content: `正文${i}`, at: null });

function setup(chosen: NoteFolder | null, over: Partial<NoteBackend> = {}) {
  let current = chosen;
  const store: FolderStore = {
    get: vi.fn(async () => current),
    set: vi.fn(async (_u: string, _p: string, f: NoteFolder) => { current = f; }),
    clear: vi.fn(async () => { current = null; }),
  };
  const backend = {
    verify: vi.fn(async () => {}), add: vi.fn(async (): Promise<Saved> => ({ folder: current ? 'chosen' : 'default' })),
    folders: vi.fn(async () => ({ folders: [WORK, { id: 'd2', name: '读书' }] as NoteFolder[] })),
    inFolder: vi.fn(async () => [note(1)]), search: vi.fn(async () => []), recent: vi.fn(async () => [note(2)]),
    read: vi.fn(async () => note(1)), ...over,
  } as unknown as NoteBackend & Record<string, ReturnType<typeof vi.fn>>;
  const provider = youdaoNotesProvider(backend, ['1'], store);
  return { provider, backend, store, chosen: () => current };
}

const ctxFor = (language: 'zh' | 'en' = 'zh'): PluginUserContext => ({
  userId: '1', timezone: 'Asia/Shanghai', language, now: new Date(),
  account: { status: 'connected', access: { token: async () => KEY, invalidate: async () => {} } },
});
type Provider = ReturnType<typeof setup>['provider'];
const act = async (p: Provider, action: string, payload?: Record<string, unknown>, text?: string) => {
  const out = await p.handleAction(ctxFor(), { action, payload, text }) as { page?: any; toast?: string };
  validateActionResult(out);
  return out;
};
const page = async (p: Provider) => validatePage(await p.getPage(ctxFor(), 'home')) as PluginPage & { blocks: any[] };
const texts = (blocks: any[]) => blocks.filter(b => b.type === 'text' || b.type === 'section' || b.type === 'notice').map(b => b.text ?? b.title);
const buttons = (blocks: any[]) => blocks.filter(b => b.type === 'buttons').flatMap(b => b.buttons);

afterEach(() => vi.restoreAllMocks());

describe('插件页顶上和列表', () => {
  it('没选：记到收藏笔记，列最近收藏', async () => {
    const t = setup(null);
    const out = await page(t.provider);
    expect(out.blocks[0]).toEqual({ type: 'text', text: '记到：收藏笔记' });
    expect(buttons(out.blocks)[0]).toMatchObject({ label: '换文件夹', action: { id: 'folder_open' } });
    expect(texts(out.blocks)).toContain('最近收藏的笔记');
    expect(t.backend.inFolder).not.toHaveBeenCalled();
  });

  it('选了：写明文件夹，列它里面的笔记', async () => {
    const t = setup(WORK);
    const out = await page(t.provider);
    expect(out.blocks[0].text).toBe('记到：工作');
    expect(texts(out.blocks)).toContain('「工作」里的笔记');
    expect(t.backend.inFolder).toHaveBeenCalledWith(KEY, 'd1', 10);
    expect(t.backend.recent).not.toHaveBeenCalled();
  });

  it('选的文件夹列不出来：说明原因，换文件夹的按钮还在', async () => {
    const t = setup(WORK, { inFolder: async () => { throw new NoteUnavailableError(); } });
    const out = await page(t.provider);
    expect(buttons(out.blocks)[0].action.id).toBe('folder_open');
    expect(out.blocks.some(b => b.type === 'input')).toBe(true);
  });
});

describe('选择页', () => {
  it('最上层：列文件夹，能用默认的，没有「记到这里」', async () => {
    const t = setup(null);
    const { page: out } = await act(t.provider, 'folder_open');
    const cards = out.blocks.find((b: any) => b.type === 'card_list').items;
    expect(cards.map((c: any) => c.title)).toEqual(['工作', '读书']);
    expect(t.backend.folders).toHaveBeenCalledWith(KEY, '0', undefined);
    expect(buttons(out.blocks).map((b: any) => b.label)).toEqual(['返回', '用默认的收藏笔记']);
  });

  it('进一层再「记到这里」；「返回」回上一层', async () => {
    const t = setup(null);
    const top = (await act(t.provider, 'folder_open')).page;
    const into = top.blocks.find((b: any) => b.type === 'card_list').items[0].action;
    const inner = (await act(t.provider, into.id, into.payload)).page;
    expect(t.backend.folders).toHaveBeenLastCalledWith(KEY, 'd1', undefined);
    expect(texts(inner.blocks)).toContain('现在在：工作');
    const [pick, back] = buttons(inner.blocks);
    expect([pick.label, back.label]).toEqual(['记到这里', '返回']);

    await act(t.provider, back.action.id, back.action.payload);
    expect(t.backend.folders).toHaveBeenLastCalledWith(KEY, '0', undefined);

    const done = await act(t.provider, pick.action.id, pick.action.payload);
    expect(t.store.set).toHaveBeenCalledWith('1', 'youdao-notes', WORK);
    expect(done.page.blocks[0].text).toBe('记到：工作');
    expect(done.toast).toBe('以后记到「工作」');
  });

  it('看更多带上翻页位置；没有下级时说清楚', async () => {
    const t = setup(null, { folders: vi.fn(async (_k: string, _p: string, after?: string) => (after ? { folders: [] } : { folders: [WORK], next: 'z9' })) as never });
    const top = (await act(t.provider, 'folder_open')).page;
    const more = buttons(top.blocks).find((b: any) => b.label === '看更多');
    const next = (await act(t.provider, more.action.id, more.action.payload)).page;
    expect(t.backend.folders).toHaveBeenLastCalledWith(KEY, '0', 'z9');
    expect(texts(next.blocks)).toContain('没有更多文件夹了');
    const empty = setup(null, { folders: async () => ({ folders: [] }) });
    expect(texts((await act(empty.provider, 'folder_open')).page.blocks)).toContain('这里没有下级文件夹');
  });

  it('用默认：删掉存的', async () => {
    const t = setup(WORK);
    const top = (await act(t.provider, 'folder_open')).page;
    const reset = buttons(top.blocks).find((b: any) => b.label === '用默认的收藏笔记');
    const done = await act(t.provider, reset.action.id);
    expect(t.store.clear).toHaveBeenCalledWith('1', 'youdao-notes');
    expect(done.page.blocks[0].text).toBe('记到：收藏笔记');
  });

  it('选文件夹的动作不记使用统计', () => {
    const p = setup(null).provider;
    expect(['folder_open', 'folder_pick', 'folder_default', 'folder_close'].map(a => p.countsAction(a))).toEqual([false, false, false, false]);
    expect(p.countsAction('add_note')).toBe(true);
  });

  it('附带数据不对的动作不存东西', async () => {
    const t = setup(null);
    await act(t.provider, 'folder_pick', { path: [{ id: 5, name: '' }] });
    await act(t.provider, 'folder_pick', {});
    expect(t.store.set).not.toHaveBeenCalled();
  });

  it('层级很深、名字很长时，附带数据仍在客户端能回传的 4 KB 内', async () => {
    const long = '长'.repeat(80);
    const t = setup(null, { folders: async () => ({ folders: [{ id: 'x'.repeat(100), name: long }] }) });
    let at = (await act(t.provider, 'folder_open')).page;
    for (let i = 0; i < 12; i++) {
      const card = at.blocks.find((b: any) => b.type === 'card_list').items[0];
      if (!card.action) break;
      expect(Buffer.byteLength(JSON.stringify(card.action.payload))).toBeLessThanOrEqual(4096);
      at = (await act(t.provider, card.action.id, card.action.payload)).page;
    }
  });
});

describe('记下以后', () => {
  const add = async (saved: Saved, language: 'zh' | 'en' = 'zh') => {
    const t = setup(WORK, { add: async () => saved });
    const capability = t.provider.capabilities.find(c => c.name === 'add_note')!;
    const chat = await capability.invoke(ctxFor(language), { content: '内容' }) as { result: any; card: any };
    validateChatCard(chat.card);
    return { t, chat };
  };
  const cardText = (card: any) => card.blocks.filter((b: any) => b.type !== 'card_list').map((b: any) => b.text).join('');

  it.each([
    [{ folder: 'chosen' } as Saved, '记到了「工作」'],
    [{ folder: 'missing' } as Saved, '「工作」找不到了，先记到收藏笔记，去插件页重新选'],
    [{ folder: 'elsewhere', where: '别处' } as Saved, '记下了，但没放进「工作」，现在在「别处」'],
    [{ folder: 'elsewhere' } as Saved, '记下了，但没放进「工作」，现在在有道默认的位置'],
  ])('卡片写明位置，给模型的结果里没有文件夹名字（%j）', async (saved, want) => {
    const { t, chat } = await add(saved);
    expect(t.backend.add ?? true).toBeTruthy();
    expect(cardText(chat.card)).toBe(want);
    expect(chat.result.saved).toBe(true);
    const toModel = JSON.stringify(chat.result);
    expect(toModel).not.toContain('工作');
    expect(toModel).not.toContain('别处');
    expect(chat.result.folder).toBeTruthy();
  });

  it('放没放对看不出来：只说记下了', async () => {
    const { chat } = await add({ folder: 'unknown' });
    expect(cardText(chat.card)).toBe('');
    expect(chat.result).toEqual({ saved: true, title: '内容' });
    const t = setup(WORK, { add: async () => ({ folder: 'unknown' }) });
    expect((await act(t.provider, 'add_note', undefined, '内容')).toast).toBe('已记到有道云笔记');
  });

  it.each([
    ['列表里没有', [note(1)], ['内容', '标题1']],
    ['列表里有但排在后面', [note(1), { id: 'new', title: '内容', content: '', at: null }], ['内容', '标题1']],
  ])('刚记的那篇一定在列表最上面（%s）', async (_l, listed, want) => {
    const t = setup(WORK, { add: async () => ({ folder: 'chosen', id: 'new' }), inFolder: async () => listed });
    const done = await act(t.provider, 'add_note', undefined, '内容');
    const items = done.page.blocks.find((b: any) => b.type === 'card_list').items;
    expect(items.map((c: any) => c.title)).toEqual(want);
    expect(items[0].body).toBe('内容');
  });

  it('没放进去的那篇不往这个文件夹的列表里补', async () => {
    const t = setup(WORK, { add: async () => ({ folder: 'elsewhere', id: 'new' }) });
    const done = await act(t.provider, 'add_note', undefined, '内容');
    expect(done.page.blocks.find((b: any) => b.type === 'card_list').items.map((c: any) => c.title)).toEqual(['标题1']);
  });

  it('没选文件夹：和原来一样', async () => {
    const t = setup(null);
    const chat = await t.provider.capabilities[0].invoke(ctxFor(), { content: '内容' }) as { result: any; card: any };
    expect(chat.result).toEqual({ saved: true, title: '内容' });
    expect(chat.card.blocks).toHaveLength(1);
    expect(t.backend.add).toHaveBeenCalledWith(KEY, { title: '内容', content: '内容' }, undefined);
  });

  it('插件页记一条：提示写明位置', async () => {
    const t = setup(WORK);
    const done = await act(t.provider, 'add_note', undefined, '内容');
    expect(done.toast).toBe('记到了「工作」');
    expect(t.backend.add).toHaveBeenCalledWith(KEY, { title: '内容', content: '内容' }, WORK);
  });

  it('聊天里看最近：列选好的文件夹，名字不给模型', async () => {
    const t = setup(WORK);
    const out = await t.provider.capabilities.find(c => c.name === 'recent_notes')!.invoke(ctxFor(), {}) as { result: any; card: any };
    expect(t.backend.inFolder).toHaveBeenCalledWith(KEY, 'd1', 10);
    expect(JSON.stringify(out.result)).not.toContain('工作');
    expect(cardText(out.card)).toContain('「工作」里的笔记');
  });

  it('工具说明写清：不能按名字指定文件夹', () => {
    const add_note = setup(null).provider.capabilities[0];
    expect(add_note.description.zh).toContain('不能按名字指定文件夹');
    expect(add_note.description.en).toMatch(/can't pick a folder by name/i);
  });

  it('日志里没有文件夹名字', async () => {
    const logged: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(JSON.stringify(args)); });
    }
    const t = setup(WORK, { inFolder: async () => { throw new Error('工作 不见了'); } });
    await page(t.provider);
    expect(logged.join('')).not.toContain('工作');
  });
});

describe('换密钥', () => {
  it('不核对、不删存的文件夹：找不到时下一次记会改存并说明', async () => {
    const t = setup(WORK, { folders: async () => ({ folders: [] }) });
    await (t.provider.account.connector as KeyConnector).verify(ctxFor(), KEY);
    expect(t.store.clear).not.toHaveBeenCalled();
    expect(t.chosen()).toEqual(WORK);
  });
});

describe('详情页和工具说明', () => {
  const provider = setup(null).provider;

  it('碰不到：写明只会挪刚记的那篇', () => {
    expect(provider.manifest.cannotDo[0].zh).toBe('修改、删除你的笔记；移动只限把刚记的那篇挪进你选的文件夹');
    expect(provider.manifest.cannotDo[0].en).toContain('only moves a note it just saved');
  });

  it('看最近：两种情况都写明', () => {
    const recent = provider.capabilities.find(c => c.name === 'recent_notes')!;
    for (const text of [provider.manifest.description.zh, recent.description.zh]) expect(text).toMatch(/没选文件夹时是最近收藏的.*那个文件夹里的/);
    for (const text of [provider.manifest.description.en, recent.description.en]) expect(text).toMatch(/folder/);
  });
});
