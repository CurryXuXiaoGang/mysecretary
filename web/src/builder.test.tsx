import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { browserBack, button, choice, click, field, flush, json, next, open, path, plugin, sent, server, setUp, signalOf, start, tearDown, text, title, type, weight } from './builder/testPage';
import { builderJson, infoOf, pushupPlan } from './builder/fixtures';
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
    expect(screen.getByRole('dialog').textContent).toContain('手机下次打开 App 以后才不再响');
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
  it('有练习计划的，删除前说明排好的练习还在；没有的不提', async () => {
    const note = '已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声';
    const asks = async () => { await click(within(document.querySelector('.page header')!).getByRole('button', { name: '删除' })); return screen.getByRole('dialog').textContent!.includes(note); };
    await open('/plugins/u-1/edit');
    expect(await asks()).toBe(false);
    cleanup();
    server.stored['u-1'].package = { ...weight, name: '一二三四五六七八九十一二三', plan: pushupPlan };
    await open('/plugins/u-1/edit');
    expect(await asks()).toBe(true);
    cleanup();
    server.canCreate = false; // 不能新建的人，在说明那一页删
    await open('/plugins/u-1/edit');
    expect(await asks()).toBe(true);
  });
  it('没设提醒的，删除时不提手机', async () => {
    const { remind: _, ...quiet } = weight;
    server.stored['u-1'].package = { ...quiet, name: '一二三四五六七八九十一二三' };
    await open('/plugins/u-1/edit');
    await click(button('删除'));
    expect(screen.getByRole('dialog').textContent).not.toContain('手机');
  });
  it('存坏的内容什么形状都读得进来，不会白屏', async () => {
    server.stored['u-1'].package = { record: { fields: [null, 3, { label: 5, options: [1, '甲'] }] }, abilities: 'x', remind: { times: [9], days: ['一'] } };
    await open('/plugins/u-1/edit');
    expect(title()).toBe('更多设置');
    expect(document.querySelector('.page header')!.textContent).toContain('删除');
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
  it('编辑到一半，手机上记了第一条，刷新：改的还在，记过的那几项锁上了', async () => {
    server.stored['u-1'].hasRecords = false;
    await open('/plugins/u-1/edit');
    await type(field('名字'), '网页上改的');
    cleanup();
    server.stored['u-1'].hasRecords = true;
    await open('/plugins/u-1/edit');
    expect(field('名字').value).toBe('网页上改的');
    await click(button(/^体重/));
    expect((screen.getByRole('combobox', { name: '体重' }) as HTMLSelectElement).disabled).toBe(true);
  });
  it('编辑时改了某项的类型、删了某项，这时手机上记了第一条，刷新：用现在的内容，不会卡在改不回去、存不上', async () => {
    const two = { ...weight, record: { fields: [...weight.record.fields, { key: 'f2', label: '腰围', type: 'number', unit: '厘米' }] } };
    for (const spoil of [
      async () => { await click(button(/^体重/)); await act(async () => { fireEvent.change(screen.getByRole('combobox', { name: '体重' }), { target: { value: 'text' } }); }); },
      async () => { await click(button(/^腰围/)); await click(button('删除')); },
    ]) {
      sessionStorage.clear();
      server.stored['u-1'] = { package: two, hasRecords: false };
      await open('/plugins/u-1/edit');
      await spoil();
      cleanup();
      server.stored['u-1'].hasRecords = true;
      await open('/plugins', '/plugins/u-1/edit');
      for (let i = 0; i < 4; i++) await next();
      await click(button('保存'));
      expect(sent('PUT', '/api/plugins/mine/u-1').at(-1).record).toEqual(two.record);
      cleanup();
    }
  });
  it('点保存的那一下，别的标签页正好切换了测试账户：不发', async () => {
    let answer!: (r: Response) => void;
    await start(/^先存着/);
    await type(field('名字'), '我的箱子');
    await next();
    server.answer = (_, url) => (url === '/api/users/me' ? new Promise((r) => { answer = r; }) : undefined);
    await click(button('保存'));
    localStorage.setItem('testMode', '1'); // 本页还没收到通知
    await act(async () => answer(json({ id: 'u1' })));
    await flush();
    expect(sent('POST', '/api/plugins/mine')).toEqual([]);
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
  it('在另一个窗口换了登录账户，这边直接点保存、试写：不发，换成那个账户的主页', async () => {
    for (const [kind, name] of [[/^先存着/, '保存'], [/^帮我写东西/, '试写一次（约 1 点）']] as const) {
      signIn('u1');
      sessionStorage.clear();
      await start(kind);
      await type(field('名字'), '我的箱子');
      await next();
      signIn('u2');
      await click(button(name));
      await flush();
      expect([path(), sent('POST', '/api/plugins/mine'), sent('POST', '/api/plugins/mine/try')]).toEqual(['/', [], []]);
      cleanup();
    }
  });
  it('左上角的返回连点两下，只退一步；退到了插件列表的，第二下也不会再退', async () => {
    const twice = async () => { for (const detail of [1, 2]) { const back = screen.queryByRole('button', { name: '返回' }); if (back) await act(async () => { fireEvent.click(back, { detail }); }); await flush(); } };
    await start(/^记东西/);
    await next();
    await twice();
    expect(text()).toContain('2/6');
    await twice();
    await twice();
    expect(path()).toBe('/plugins');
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

describe('起草计划时走开', () => {
  const DRAFT = '/api/plugins/mine/plan-draft', GO = '让 AI 起草计划（约 1 点）', LATE = () => json({ name: '俯卧撑', ...pushupPlan });
  let answer: (r: Response) => void;
  // 写一句，点了起草，还没等到
  const drafting = async (reply: () => Promise<Response> = () => new Promise((r) => { answer = r; })) => {
    server.answer = (_, url) => (url === DRAFT ? reply() : undefined);
    await start(/^按周练习/);
    await type(field('你想练什么？'), '练琴，每周 3 次');
    await click(button(GO));
    expect(signalOf(DRAFT).aborted).toBe(false);
  };
  const late = async () => { await act(async () => answer(LATE())); await flush(); };

  it('Scenario 起草到一半按后退：请求断开，回到第一步；再选按周练习，那段话还在，不说没起草出来，能再点', async () => {
    // 和真的浏览器一样：断开时请求当场失败
    await drafting(() => new Promise((_, fail) => { signalOf(DRAFT).addEventListener('abort', () => fail(new DOMException('走开了', 'AbortError'))); }));
    await browserBack();
    expect([path(), signalOf(DRAFT).aborted, text().includes('你想让它帮你做什么？')]).toEqual(['/plugins/new', true, true]);
    await click(button(/^按周练习/));
    expect([field('你想练什么？').value, screen.queryByRole('alert'), button(GO).disabled]).toEqual(['练琴，每周 3 次', null, false]);
  });
  it('走开以后自己写好一份：晚到的计划不会把它换掉', async () => {
    await drafting();
    await click(button('返回'));
    await click(button(/^按周练习/));
    await click(button('也可以自己一项一项写'));
    await type(field('名字'), '练琴');
    await late();
    expect([title(), field('名字').value, field('这一段叫什么').value, field('想开始时，说').value]).toEqual(['看看这份计划', '练琴', '', '开始练琴']);
  });
  it('走开又回来，马上再起草一次：上一次晚到的不算，等的是这一次', async () => {
    await drafting();
    const first = answer;
    await click(button('上一步'));
    await click(button(/^按周练习/));
    await click(button(GO));
    await act(async () => first(LATE()));
    await flush();
    expect([text().includes('2/4'), button('正在起草，要等一会儿…').disabled]).toEqual([true, true]);
    await late();
    expect([title(), field('名字').value]).toEqual(['看看这份计划', '俯卧撑']);
  });
  it('还在核对是不是本人就走开了：不再发起草的请求，不扣点', async () => {
    await start(/^按周练习/);
    let me!: (r: Response) => void;
    server.answer = (_, url) => (url === '/api/users/me' ? new Promise((r) => { me = r; }) : undefined);
    await click(button(GO));
    await browserBack();
    await act(async () => me(json({ id: 'u1' })));
    await flush();
    expect(sent('POST', DRAFT)).toEqual([]);
  });
  it('重新起草时没等写完就点了下一步：断开，用的还是原来那份', async () => {
    server.answer = (_, url) => (url === DRAFT ? Promise.resolve(LATE()) : undefined);
    await start(/^按周练习/);
    await click(button(GO));
    await type(field('名字'), '我的俯卧撑');
    await click(button('上一步'));
    server.answer = (_, url) => (url === DRAFT ? new Promise((r) => { answer = r; }) : undefined);
    await click(button('重新起草（约 1 点），会换掉现在这份'));
    await next();
    expect(signalOf(DRAFT).aborted).toBe(true);
    await late();
    expect(field('名字').value).toBe('我的俯卧撑');
  });
  it('关掉页面、去了别的网站：断开；浏览器原样恢复这一页时，按钮又能点', async () => {
    await drafting();
    cleanup();
    expect(signalOf(DRAFT).aborted).toBe(true);
    await open('/plugins/new'); // 接着填
    server.answer = (_, url) => (url === DRAFT ? new Promise((r) => { answer = r; }) : undefined);
    await click(button(GO));
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect([signalOf(DRAFT).aborted, button(GO).disabled]).toEqual([true, false]);
    await click(button(GO));
    await late();
    expect(title()).toBe('看看这份计划');
  });
  it('Scenario 改到一半刷新：还在第 3 步，改过的那一段还在，不重新起草', async () => {
    await drafting();
    await late();
    await click(button(/^第 5–8 周 · 上强度/));
    await act(async () => { fireEvent.change(screen.getAllByRole('combobox', { name: '标准俯卧撑' })[0], { target: { value: '4' } }); });
    cleanup();
    await open('/plugins/new');
    expect([title(), text().includes('3/4')]).toEqual(['看看这份计划', true]);
    expect(text()).toContain('标准俯卧撑，每周 4 次，每次 20 分钟');
    expect(sent('POST', DRAFT)).toHaveLength(1);
  });
  // Safari 一要离开就先掐掉请求；pagehide 要等新网页有了回音才来，网页慢的时候差好几百毫秒
  it.each([['马上就来', false], ['过了一会儿才来', true]])('Safari 里刷新、去别的网站：请求先报错，pagehide %s，回来都不多一句网络失败', async (_, slow) => {
    let fail!: (e: Error) => void;
    await drafting(() => new Promise((_ok, no) => { fail = no; }));
    await act(async () => fail(new TypeError('Load failed')));
    if (slow) await screen.findByRole('alert', undefined, { timeout: 5000 });
    else expect(screen.queryByRole('alert'), '不马上说，免得红字闪一下').toBeNull();
    let kept = '';
    await act(async () => { window.dispatchEvent(new Event('pagehide')); kept = sessionStorage.getItem('pluginDraft:u1:new')!; }); // 刷新的话，这一下之后页面就没了
    expect([kept.includes('练琴，每周 3 次'), kept.includes('网络连接失败')]).toEqual([true, false]);
    await act(async () => { await new Promise((r) => setTimeout(r, 700)); });
    expect([screen.queryByRole('alert'), button(GO).disabled], '原样恢复的').toEqual([null, false]);
    cleanup();
    await open('/plugins/new');
    expect([screen.queryByRole('alert'), field('你想练什么？').value], '重新加载的').toEqual([null, '练琴，每周 3 次']);
  });
  it('点起草时登录过期：去登录，回来以后那段话还在，不留着"请先登录"', async () => {
    await start(/^按周练习/);
    await type(field('你想练什么？'), '练琴');
    cookie.user = null;
    await click(button(GO));
    expect([redirected.length, sent('POST', DRAFT)]).toEqual([1, []]);
    cleanup();
    signIn();
    await open('/plugins/new');
    expect([field('你想练什么？').value, screen.queryByRole('alert'), button(GO).disabled]).toEqual(['练琴', null, false]);
  });
  it('在另一个窗口换了登录账户，这边直接点起草：不发，换成那个账户的主页', async () => {
    await start(/^按周练习/);
    signIn('u2');
    await click(button(GO));
    await flush();
    expect([path(), sent('POST', DRAFT)]).toEqual(['/', []]);
  });
});

describe('从哪里进', () => {
  it('Scenario 在电脑上建一个体重插件：列表的「新建插件」，选用途、点例子、一路点到保存，打开它的详情页', async () => {
    await open('/plugins');
    await click(screen.getByRole('link', { name: '新建插件' }));
    expect(path()).toBe('/plugins/new');
    await click(button(/^记东西，回头看/));
    await click(choice('体重'));
    for (let i = 0; i < 4; i++) await next();
    expect(title()).toBe('建好以后是这样');
    await click(button('保存'));
    expect(sent('POST', '/api/plugins/mine')).toEqual([{ language: 'zh', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '体重，说一句就记下',
      record: { fields: [{ label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
      abilities: [{ action: 'add_record', example: '今天早上 62.5 公斤' }, { action: 'show_recent', example: '最近体重怎么样' }], page: { show: 'records' } }]);
    expect(path()).toBe('/plugins/u-new');
    await browserBack();
    expect(path()).toBe('/plugins'); // 不会回到填好的表单，再点一次又建一个
  });
  it('从设置页进的插件列表：新建完、看完详情，返回回到列表', async () => {
    await open('/settings');
    await click(screen.getByRole('link', { name: /插件/ }));
    await click(screen.getByRole('link', { name: '新建插件' }));
    await click(button(/^先存着/));
    await next();
    await click(button('保存'));
    expect(path()).toBe('/plugins/u-new');
    await click(button('返回'));
    await click(screen.getByRole('link', { name: '设置' }));
    expect(path()).toBe('/settings');
  });
  it('Scenario 只改名字：详情页的「编辑」，记过的和提醒都不变，存好回到详情页', async () => {
    await open('/plugins', '/plugins/u-1');
    await click(screen.getByRole('link', { name: '编辑' }));
    expect(path()).toBe('/plugins/u-1/edit');
    expect([title(), field('名字').value]).toEqual(['记东西，回头看', '体重记录']);
    expect(screen.queryByRole('radio', { name: '喝水' })).toBeNull(); // 编辑时没有现成的例子
    await type(field('名字'), '称重');
    for (let i = 0; i < 4; i++) await next();
    await click(button('保存'));
    const { version, ...rest } = weight;
    expect([version, sent('PUT', '/api/plugins/mine/u-1')]).toEqual([1, [{ ...rest, name: '称重' }]]);
    expect(path()).toBe('/plugins/u-1');
    await browserBack();
    expect(path()).toBe('/plugins');
  });
  it('还不知道能不能新建时点「需要修改」：也进编辑，不会只让人删掉它', async () => {
    let tell!: (r: Response) => void;
    server.shelf = [plugin('u-1', { needsFix: true })];
    server.stored['u-1'].needsFix = true;
    server.answer = (_, url) => (url === '/api/plugins/builder' ? new Promise((r) => { tell = r; }) : undefined);
    await open('/plugins');
    expect(screen.queryByRole('link', { name: '新建插件' })).toBeNull();
    await click(screen.getByRole('link', { name: /体重记录/ }));
    expect(path()).toBe('/plugins/u-1/edit');
    await act(async () => tell(json({ ...builderJson.zh, canCreate: true })));
    await flush();
    expect(field('名字').value).toBe('体重记录');
  });
  it('还不知道能不能新建时点进来的，其实不能新建：说清楚，也能在这里删掉', async () => {
    server.canCreate = false;
    server.shelf = [plugin('u-1', { needsFix: true })];
    server.stored['u-1'].needsFix = true;
    await open('/plugins', '/plugins/u-1/edit');
    expect(text()).toContain('你还不能新建插件');
    await click(button('删除'));
    await click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除' }));
    expect([path(), screen.queryByText('体重记录')]).toEqual(['/plugins', null]);
    cleanup();
    server.shelf = [plugin('u-1')];
    server.stored['u-1'].needsFix = false;
    await open('/plugins/u-1/edit');
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull(); // 好好的插件在详情页删
  });
  it('没取到能不能新建：在详情页上切回来时再取一次，「编辑」就有了', async () => {
    let down = true;
    server.answer = (_, url) => (down && url === '/api/plugins/builder' ? json({ message: '服务器开小差了' }, 500) : undefined);
    await open('/plugins/u-1');
    expect(screen.queryByRole('link', { name: '编辑' })).toBeNull();
    down = false;
    await act(async () => switchTabs());
    await flush();
    expect(screen.getByRole('link', { name: '编辑' })).toBeTruthy();
  });
  it('没取到能不能新建：在列表上点「重试」、人回来时再取一次，两个入口就有了', async () => {
    let down = true;
    server.answer = () => (down ? json({ message: '服务器开小差了' }, 500) : undefined);
    const user = server.answer;
    server.answer = (method, url, body) => (url === '/api/users/me' ? undefined : user(method, url, body));
    await open('/plugins');
    down = false;
    await click(button('重试'));
    await flush();
    expect(screen.getByRole('link', { name: '新建插件' })).toBeTruthy();
  });
  it('Scenario 不能新建的用户：看不到两个入口，直接打开也说明还不能', async () => {
    server.canCreate = false;
    await open('/plugins');
    expect(screen.queryByRole('link', { name: '新建插件' })).toBeNull();
    cleanup();
    await open('/plugins/u-1');
    expect(screen.queryByRole('link', { name: '编辑' })).toBeNull();
    for (const at of ['/plugins/new', '/plugins/u-1/edit']) {
      cleanup();
      await open(at);
      expect(text()).toContain('你还不能新建插件');
    }
  });
  it('读不出来的插件：列表里点它进编辑，当场说哪里不对，改好能存上，回到列表', async () => {
    server.shelf = [plugin('u-1', { needsFix: true })];
    server.stored = { 'u-1': { package: { ...weight, name: '一二三四五六七八九十一二三' }, needsFix: true, hasRecords: true } };
    await open('/plugins');
    await click(screen.getByRole('link', { name: /体重记录/ }));
    expect(path()).toBe('/plugins/u-1/edit');
    expect(text()).toContain('最多 12 个字');
    expect(button('下一步').disabled).toBe(true);
    await type(field('名字'), '体重');
    for (let i = 0; i < 4; i++) await next();
    await click(button('保存'));
    expect(sent('PUT', '/api/plugins/mine/u-1')).toHaveLength(1);
    expect(path()).toBe('/plugins');
  });
});
