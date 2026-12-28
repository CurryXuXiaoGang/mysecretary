import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { browserBack, button, choice, click, field, flush, json, next, open, path, plugin, sent, server, setUp, start, tearDown, text, title, type, weight } from './builder/testPage';
import { infoOf } from './builder/fixtures';
import { reduce, startNew } from './builder/state';
import { useBuilder } from './builder/useBuilder';
import { setLang } from './i18n';
import { Crashed } from './pages/Crashed';
import { cookie, gone as redirected, inTest, signIn, switchTabs } from './testSession';

beforeEach(setUp);
afterEach(tearDown);

describe('直接打开', () => {
  it('Scenario 英文界面改中文插件：仍是中文插件，图标上的汉字不算错', async () => {
    setLang('en', true);
    await open('/plugins/u-1/edit');
    expect(title()).toBe('Keep a log');
    expect(button('Next').disabled).toBe(false);
    for (let i = 0; i < 4; i++) await click(button('Next'));
    await click(button('Save'));
    expect(sent('PUT', '/api/plugins/mine/u-1')[0]).toMatchObject({ language: 'zh', icon: { glyph: '重' } });
    expect(sent('POST', '/api/plugins/mine/preview').every((x) => x.language === 'zh')).toBe(true);
    expect(path()).toBe('/plugins/u-1'); // 直接打开的没有上一页，存好去详情页
  });
  it('已经建满：一进来就说，不等填完保存才说；编辑不受影响', async () => {
    server.shelf = Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
    server.stored['u-0'] = { package: weight };
    await open('/plugins/new');
    expect(text()).toContain('最多建 20 个插件，先删掉一个再来');
    expect(screen.queryByRole('button', { name: /记东西/ })).toBeNull();
    cleanup();
    await open('/plugins/u-0/edit');
    expect(title()).toBe('记东西，回头看');
  });
  it.each([['/api/plugins/builder', '/plugins/new'], ['/api/plugins/mine/u-1', '/plugins/u-1/edit']])('%s 取不到：说明原因，能重试', async (url, at) => {
    server.answer = (_, to) => (to === url ? json({ message: '服务器开小差了' }, 500) : undefined);
    await open(at);
    expect(text()).toContain('服务器开小差了');
    server.answer = () => undefined;
    await click(button('重试'));
    expect(text()).not.toContain('服务器开小差了');
    expect(document.querySelector('.builder')).toBeTruthy();
  });
});

it('画页面时出了错：不露出路由自带的英文报错页；点「重试」重新打开这一页，没保存的内容不留', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  sessionStorage.setItem('pluginDraft:u1:new', '{}');
  const Broken = () => { throw new Error('boom'); };
  render(<RouterProvider router={createMemoryRouter([{ path: '*', element: <Broken />, errorElement: <Crashed /> }])} />);
  expect(document.body.textContent).toBe('操作失败，请稍后重试 重试');
  await click(button('重试'));
  expect([redirected, Object.keys(sessionStorage)]).toEqual([['/'], []]);
});

describe('读不出来的插件', () => {
  const remove = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });
  beforeEach(() => {
    server.shelf = [plugin('u-1', { needsFix: true })];
    server.stored = { 'u-1': { package: { ...weight, name: '一二三四五六七八九十一二三' }, needsFix: true, hasRecords: true } };
  });
  it('改不好就删：先确认；没删掉在对话框里说原因，再点能删；删完回列表，改到一半的也不再问', async () => {
    await open('/plugins', '/plugins/u-1/edit');
    await type(field('名字'), '体重');
    await click(button('删除'));
    expect(screen.getByRole('dialog').textContent).toContain('删除后，这个插件和它记下的内容都会删除');
    server.answer = (method) => (method === 'DELETE' ? json({ message: '服务器开小差了' }, 500) : undefined);
    await click(remove('删除'));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe('服务器开小差了');
    server.answer = () => undefined;
    await click(remove('删除'));
    expect([path(), screen.queryByRole('dialog'), screen.queryByText('体重记录')]).toEqual(['/plugins', null, null]);
    expect(Object.keys(sessionStorage)).toEqual([]);
  });
  it('内容整个取不到：说明原因，也能删；已经不在了的没有「删除」', async () => {
    server.answer = (method, url) => (method === 'GET' && url === '/api/plugins/mine/u-1' ? json({ message: '服务器开小差了' }, 500) : undefined);
    await open('/plugins/u-1/edit');
    expect(text()).toContain('服务器开小差了');
    await click(button('删除'));
    await click(remove('删除'));
    expect(path()).toBe('/plugins');
    cleanup();
    await open('/plugins/u-0/edit');
    expect(text()).toContain('插件不存在');
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
  });
  it('存坏的内容什么形状都读得进来，不会白屏', async () => {
    server.stored['u-1'].package = { record: { fields: [null, 3, { label: 5, options: [1, '甲'] }] }, abilities: 'x', remind: { times: [9], days: ['一'] } };
    await open('/plugins/u-1/edit');
    expect(title()).toBe('更多设置');
    expect(document.querySelector('header')!.textContent).toContain('删除');
  });
});

describe('Scenario 后退是上一步，填过的不会白填', () => {
  it('Scenario 填到第 3 步按了浏览器的后退：回到第 2 步，填过的都在；页面上的返回和「上一步」也一样', async () => {
    await start(/^记东西/);
    await type(field('名字'), '我的水');
    await next();
    expect(text()).toContain('3/6');
    await browserBack();
    expect([path(), text().includes('2/6'), field('名字').value]).toEqual(['/plugins/new', true, '我的水']);
    await next();
    await click(button('返回'));
    expect(text()).toContain('2/6');
    await click(button('上一步'));
    expect(text()).toContain('你想让它帮你做什么？');
    await click(button(/^记东西/));
    expect(field('名字').value).toBe('我的水');
  });
  it('Scenario 填到一半刷新：还在第 3 步，填过的都在', async () => {
    await start(/^记东西/);
    await click(choice('自己定'));
    await type(field('名字'), '俯卧撑');
    await type(field('每次记什么'), '个数');
    await next();
    cleanup();
    await open('/plugins/new');
    expect(text()).toContain('3/6');
    expect(field('记的时候').value).toBe('记一下个数');
    await click(button('上一步'));
    await type(field('名字'), '跑步');
    await next();
    expect(field('问的时候').value).toBe('最近跑步怎么样'); // 代填也接着
  });
  it('Scenario 登录过期：点保存时去登录，回来以后填过的都在，再点能存上', async () => {
    await start(/^先存着/);
    await type(field('名字'), '灵感箱');
    await next();
    cookie.user = null;
    await click(button('保存'));
    expect(redirected).toHaveLength(1);
    cleanup();
    signIn();
    await open('/plugins/new');
    expect(title()).toBe('建好以后是这样');
    await click(button('保存'));
    expect(sent('POST', '/api/plugins/mine').at(-1)).toMatchObject({ name: '灵感箱' });
    expect(path()).toBe('/plugins/u-new');
  });
  it('Scenario 不要了：退回第 1 步再返回，先问；留下什么都不变，离开以后再新建从头开始', async () => {
    await start(/^帮我写东西/);
    await type(field('名字'), '我的周报');
    await browserBack();
    await browserBack();
    expect(path()).toBe('/plugins/new');
    const ask = () => screen.getByRole('dialog', { name: '还没保存，要离开吗？' });
    await click(within(ask()).getByRole('button', { name: '留下' }));
    expect([path(), screen.queryByRole('dialog')]).toEqual(['/plugins/new', null]);
    await click(button(/^帮我写东西/));
    expect(field('名字').value).toBe('我的周报');
    await click(button('上一步'));
    await click(button('返回'));
    await click(within(ask()).getByRole('button', { name: '离开' }));
    expect(path()).toBe('/plugins');
    cleanup();
    await start(/^帮我写东西/);
    expect(field('名字').value).toBe('周报助手');
  });
  it('Scenario 只是看看：点「编辑」什么都没改就返回，不问；只选了用途就走，也不问', async () => {
    await open('/plugins/u-1', '/plugins/u-1/edit');
    await browserBack();
    expect(path()).toBe('/plugins/u-1');
    cleanup();
    await start(/^记东西/);
    await browserBack();
    await browserBack();
    expect(path()).toBe('/plugins');
  });
  it('选了用途、什么都没改就走：不留着，再来从头开始', async () => {
    await start(/^记东西/);
    await next();
    await click(button('上一步'));
    await click(button('上一步'));
    await click(button('返回'));
    expect([path(), Object.keys(sessionStorage)]).toEqual(['/plugins', []]);
  });
  it('编辑到一半，插件在手机上改过：用新的内容，不接着旧的填', async () => {
    await open('/plugins/u-1/edit');
    await type(field('名字'), '网页上改的');
    cleanup();
    await open('/plugins/u-1/edit');
    expect(field('名字').value).toBe('网页上改的');
    cleanup();
    server.stored['u-1'].package = { ...weight, name: '手机上改的' };
    await open('/plugins/u-1/edit');
    expect(field('名字').value).toBe('手机上改的');
  });
  it('改到一半，在别的标签页换了账户：回到这个标签页，换成那个账户的主页，不问也不拦', async () => {
    await start(/^记东西/);
    await type(field('名字'), '我的水');
    signIn('u2');
    await act(async () => switchTabs());
    await flush();
    expect([path(), screen.queryByRole('dialog')]).toEqual(['/', null]);
    cleanup();
    signIn(); // 换回来接着填
    await open('/plugins/new');
    expect(field('名字').value).toBe('我的水');
  });
  it('试写还没回来就存好了、选了离开：晚到的结果不会把内容又存回去', async () => {
    let answer!: (r: Response) => void;
    server.answer = (_, url) => (url === '/api/plugins/mine/try' ? new Promise((r) => { answer = r; }) : undefined);
    const info = infoOf(), write = info.purposes.find((p) => p.kind === 'write')!;
    const { result } = renderHook(() => useBuilder('u1', info, reduce(startNew('zh'), { type: 'choose', purpose: write }, info), ''));
    expect(Object.keys(sessionStorage)).toEqual(['pluginDraft:u1:new']);
    await act(async () => { void result.current.tryWrite(); });
    await act(async () => { result.current.forget(); answer(json({ text: '写好了' })); });
    await flush();
    expect(result.current.state.works.report.tried?.text).toBe('写好了');
    expect(Object.keys(sessionStorage)).toEqual([]);
  });
  it('左上角的返回连点两下，只退一步', async () => {
    await start(/^记东西/);
    await next();
    await act(async () => { fireEvent.click(button('返回'), { detail: 1 }); });
    await act(async () => { fireEvent.click(button('返回'), { detail: 2 }); });
    expect(text()).toContain('2/6');
  });
  it('退出登录、换了账户看不到；新建和编辑各记各的', async () => {
    await start(/^记东西/);
    await type(field('名字'), '我的水');
    cleanup();
    await open('/plugins/u-1/edit');
    expect(field('名字').value).toBe('体重记录');
    cleanup();
    inTest();
    await open('/plugins/new');
    expect(text()).toContain('你想让它帮你做什么？');
    cleanup();
    localStorage.removeItem('testMode');
    await open('/settings');
    await click(button('退出登录'));
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '退出' }));
    cleanup();
    signIn();
    await open('/plugins/new');
    expect(text()).toContain('你想让它帮你做什么？');
  });
});
