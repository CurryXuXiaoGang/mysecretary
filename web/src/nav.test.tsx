import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { click, field, json, open, path, sent, server, setUp, start, tearDown, type } from './builder/testPage';
import { usage } from './analytics/usage';
import { gone, inTest } from './testSession';

const media = (matches: (query: string) => boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), addEventListener() {}, removeEventListener() {} }));
const desktop = () => media((q) => q.includes('min-width'));
const phone = () => media((q) => q.includes('max-width'));
const site = () => document.querySelector<HTMLElement>('.site')!;
const appNav = () => screen.getByRole('navigation', { name: /^(我的秘书|mysecretary)$/ });
const link = (name: string | RegExp, within_: HTMLElement = appNav()) => within(within_).getByRole('link', { name });
const current = () => [...appNav().querySelectorAll('[aria-current]')].map((e) => e.textContent);
const items = () => within(appNav()).getAllByRole('link').map((e) => e.textContent);

beforeEach(() => { setUp(); desktop(); });
afterEach(() => { tearDown(); usage.tracker = undefined; });

describe('页眉', () => {
  it('和 curryxu.com 一样的几项；别的站当前标签页打开；「我的秘书」是当前，点了回主页', async () => {
    await open('/settings');
    const nav = within(site()).getByRole('navigation', { name: '主导航' });
    expect(within(site()).getByRole('link', { name: 'curryxu' }).getAttribute('href')).toBe('https://curryxu.com');
    expect(within(nav).getAllByRole('link').filter((a) => !a.closest('[hidden]')).map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('target')])).toEqual([
      ['博客', 'https://blog.curryxu.com', null], ['我的秘书', '/', null],
      ['每日 AI 新闻', 'https://curryxu.com/news', null], ['账号', 'https://curryxu.com/account', null],
    ]);
    const secretary = within(nav).getByRole('link', { name: '我的秘书' });
    expect(secretary.getAttribute('aria-current')).toBe('true');
    await click(secretary);
    expect(path()).toBe('/');
    expect(gone).toEqual([]);
  });
  it('下载是个下拉：点开看到一项，Esc 收起、焦点回到按钮；点别处也收起', async () => {
    await open('/settings');
    const toggle = within(site()).getByRole('button', { name: '下载' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    const item = within(site()).getByRole('link', { name: /用说话就能管日程的 AI 秘书/ });
    expect([toggle.getAttribute('aria-expanded'), item.getAttribute('href')]).toEqual(['true', 'https://curryxu.com/download']);
    await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    expect([toggle.getAttribute('aria-expanded'), document.activeElement]).toEqual(['false', toggle]);
    await click(toggle);
    await act(async () => { fireEvent.pointerDown(document.body); });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
  it('窄屏收成菜单按钮', async () => {
    phone();
    await open('/settings');
    expect(within(site()).queryByRole('navigation')).toBeNull();
    const toggle = within(site()).getByRole('button', { name: '菜单' });
    await click(toggle);
    const menu = within(site()).getByRole('navigation', { name: '主导航' });
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(['博客', '我的秘书', '每日 AI 新闻', '账号', '我的秘书']);
    await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    expect([toggle.getAttribute('aria-expanded'), document.activeElement]).toEqual(['false', toggle]);
  });
  it('语言按钮和设置里的语言是同一件事：立即换，写进账号；写不进去时保持刚选的并说明', async () => {
    await open('/');
    await click(within(site()).getByRole('button', { name: 'English' }));
    expect(link('Plugins')).toBeTruthy();
    expect(sent('PATCH', '/api/users/me/settings')).toEqual([{ accountLanguage: 'en' }]);
    server.answer = (method) => (method === 'PATCH' ? json({ message: 'x' }, 500) : undefined);
    await click(within(site()).getByRole('button', { name: '中文' }));
    expect(link('插件')).toBeTruthy();
    expect(screen.getByText('保存失败，请稍后重试')).toBeTruthy();
  });
  it('引导页只有页眉，没有第二行', async () => {
    await open('/onboarding');
    expect(site()).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '我的秘书' })).toBeNull();
  });
});

describe('第二行', () => {
  it.each([
    ['/', '聊天与日历'], ['/task/7', '聊天与日历'], ['/review', '目标与复盘'], ['/plugins', '插件'], ['/plugins/u-1', '插件'],
    ['/plugins/new', '插件'], ['/plugin/u-1', '插件'], ['/settings', '设置'], ['/billing', '设置'], ['/feedback', '设置'], ['/about', '设置'],
  ])('%s 算在「%s」下', async (at, name) => {
    server.answer = (_, url) => (url === '/api/tasks/7' ? json({ id: '7', level: 4, title: '跑步', periodStart: '2026-12-29', periodEnd: '2026-12-29', status: 1 })
      : url === '/api/billing/orders' ? json({ orders: [] }) : undefined);
    await open(at);
    expect(items()).toEqual(['聊天与日历', '目标与复盘', '插件', '设置']);
    expect(current()).toEqual([name]);
    expect(appNav().textContent).toContain('小白');
  });
  it('窄屏是五项，没有头像和名字；主页不另有聊天和日历的标签', async () => {
    phone();
    await open('/');
    expect(items()).toEqual(['聊天', '日历', '目标与复盘', '插件', '设置']);
    expect(current()).toEqual(['聊天']);
    expect(appNav().textContent).not.toContain('小白');
    expect(document.querySelector('.tabs')).toBeNull();
    expect(screen.queryByRole('button', { name: '日历' })).toBeNull();
  });
  it('窄屏从别的页面点「日历」看到月历，记一次切到日历；在日历上再点不重复记', async () => {
    phone();
    const record = vi.fn();
    usage.tracker = { record, setAccount() {}, pageChanged() {}, headers: {} } as never;
    await open('/settings');
    await click(link('日历'));
    expect([path(), current(), !!document.querySelector('.side .grid')]).toEqual(['/', ['日历'], true]);
    await click(link('日历'));
    expect(record.mock.calls.filter((c) => c[0] === 'calendar_viewed')).toEqual([['calendar_viewed', { view: 'month' }]]);
    await click(link('设置'));
    await click(link('日历'));
    expect(current()).toEqual(['日历']);
    await click(link('聊天'));
    expect([current(), document.querySelector('.side')]).toEqual([['聊天'], null]);
  });
  it('测试账户的横条在两行上面', async () => {
    inTest();
    await open('/settings');
    const banner = document.querySelector('.banner')!;
    expect(banner.compareDocumentPosition(site()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('草稿留着：从主页去插件再回来', async () => {
    await open('/');
    await type(screen.getByRole('textbox'), '写到一半');
    await click(link('插件'));
    await click(link('聊天与日历'));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('写到一半');
  });
});

describe('新建插件里从导航栏走开', () => {
  const dialog = () => screen.queryByRole('dialog');
  const choose = (name: string) => click(within(dialog()!).getByRole('button', { name }));
  const fill = async () => {
    await start(/记东西/);
    await type(field('名字'), '喝水');
  };
  it.each(['插件', '设置', '聊天与日历'])('点第二行的「%s」先问；留下什么都不变，离开就走', async (name) => {
    await fill();
    await click(link(name));
    expect([path(), !!dialog()]).toEqual(['/plugins/new', true]);
    await choose('留下');
    expect((field('名字') as HTMLTextAreaElement).value).toBe('喝水');
    await click(link(name));
    await choose('离开');
    expect([path(), Object.keys(sessionStorage)]).toEqual([name === '插件' ? '/plugins' : name === '设置' ? '/settings' : '/', []]);
  });
  it('点页眉的「我的秘书」也问', async () => {
    await fill();
    await click(within(site()).getByRole('link', { name: '我的秘书' }));
    expect([path(), !!dialog()]).toEqual(['/plugins/new', true]);
  });
  it('点去别的网站的链接也问：离开才走', async () => {
    await fill();
    await click(within(site()).getByRole('link', { name: '博客' }));
    expect([!!dialog(), gone]).toEqual([true, []]);
    await choose('留下');
    await click(within(site()).getByRole('link', { name: 'curryxu' }));
    await choose('离开');
    expect(gone).toEqual(['https://curryxu.com/']);
    expect(Object.keys(sessionStorage)).toEqual([]);
  });
  it('什么都没改的不问', async () => {
    await start(/记东西/);
    const blog = within(site()).getByRole('link', { name: '博客' });
    expect(fireEvent.click(blog)).toBe(true); // 没拦：照常走链接
    await click(link('插件'));
    expect([path(), dialog()]).toEqual(['/plugins', null]);
  });
});
