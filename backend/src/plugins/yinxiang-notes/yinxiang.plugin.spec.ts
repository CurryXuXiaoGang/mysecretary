import { describe, it, expect, vi } from 'vitest';
import { yinxiangNotesProvider } from './yinxiang.plugin';
import type { Note, NoteBackend, NoteFolder, Saved } from '../personal-notes/note-backend';
import type { FolderStore } from '../personal-notes/note-folders';
import { validateActionResult, validatePage } from '../plugin-output';
import type { KeyConnector, PluginUserContext } from '../plugin.types';

const WORK = { id: 'b1', name: '工作' };
const note: Note = { id: 'n1', title: '标题', content: '正文', at: null };

function setup(chosen: NoteFolder | null, saved: Saved = { folder: 'default' }) {
  let current = chosen;
  const store: FolderStore = {
    get: async () => current,
    set: async (_u, _p, f) => { current = f; },
    clear: async () => { current = null; },
  };
  const backend = {
    verify: vi.fn(), add: vi.fn(async () => saved), search: vi.fn(async () => []), read: vi.fn(async () => note),
    folders: vi.fn(async () => ({ folders: [WORK, { id: 'b2', name: '项目 / 读书' }] })),
    inFolder: vi.fn(async () => [note]), recent: vi.fn(async () => [note]),
  } as unknown as NoteBackend;
  return { provider: yinxiangNotesProvider(backend, ['1'], store), chosen: () => current };
}

const ctx = (language: 'zh' | 'en' = 'zh'): PluginUserContext => ({
  userId: '1', timezone: 'Asia/Shanghai', language, now: new Date(),
  account: { status: 'connected', access: { token: async () => 'k', invalidate: async () => {} } },
});
const act = async (p: ReturnType<typeof setup>['provider'], action: string, payload?: Record<string, unknown>, text?: string) => {
  const out = await p.handleAction(ctx(), { action, payload, text }) as { page?: any; toast?: string };
  validateActionResult(out);
  return out;
};
const page = async (p: ReturnType<typeof setup>['provider'], language: 'zh' | 'en' = 'zh') =>
  validatePage(await p.getPage(ctx(language), 'home')) as { blocks: any[] };
const buttons = (blocks: any[]) => blocks.filter(b => b.type === 'buttons').flatMap(b => b.buttons.map((x: any) => x.label));

describe('印象笔记插件', () => {
  it('只对名单里的人可见；取令牌的第一步说清要国内版会员', () => {
    const { provider } = setup(null);
    expect(provider.manifest.id).toBe('yinxiang-notes');
    expect(provider.isAvailableTo({ userId: '1', language: 'zh' })).toBe(true);
    expect(provider.isAvailableTo({ userId: '9', language: 'zh' })).toBe(false);
    const guide = (provider.account.connector as KeyConnector).guide;
    expect(guide.url).toBe('https://app.yinxiang.com/third/skills-oauth/');
    expect(guide.steps[0].zh).toMatch(/国内版.*会员/);
    expect(guide.steps[0].en).toMatch(/China.*member/i);
  });

  it('取令牌的步骤里说清怎么撤销、撤销会连累别的工具', () => {
    const { steps } = (setup(null).provider.account.connector as KeyConnector).guide;
    expect(steps.at(-1)!.zh).toMatch(/撤销.*生成它的那个网页.*全部令牌.*别的工具/);
    expect(steps.at(-1)!.en).toMatch(/revoke.*page where you created.*every token.*other tools/i);
  });

  it('插件页用笔记本的叫法', async () => {
    const out = await page(setup(null).provider);
    expect(out.blocks[0].text).toBe('记到：默认笔记本');
    expect(buttons(out.blocks)).toContain('换笔记本');
    expect(out.blocks.some(b => b.title === '最近 30 天的笔记')).toBe(true);
    expect((await page(setup(null).provider, 'en')).blocks[0].text).toBe('Saving to: Default notebook');
  });

  it('选择页：点一下笔记本就选中', async () => {
    const t = setup(null);
    const { page: list } = await act(t.provider, 'folder_open');
    expect(list.blocks[0].text).toBe('点一个笔记本就记到那里');
    expect(buttons(list.blocks)).toEqual(['返回', '用默认笔记本']);
    const cards = list.blocks.find((b: any) => b.type === 'card_list').items;
    expect(cards.map((c: any) => c.title)).toEqual(['工作', '项目 / 读书']);
    const out = await act(t.provider, cards[0].action.id, cards[0].action.payload);
    expect(t.chosen()).toEqual(WORK);
    expect(out.page.blocks[0].text).toBe('记到：工作');
  });

  it('选的笔记本没了：提示里说的是默认笔记本', async () => {
    const t = setup(WORK, { folder: 'missing', id: 'n9' });
    const out = await act(t.provider, 'add_note', undefined, '内容');
    expect(out.toast).toBe('「工作」找不到了，先记到默认笔记本，去插件页重新选');
  });
});
