import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from './App';
import { setLang } from './i18n';
import { resetSession, signIn } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();

type Item = { title: string; count: number; minutes: number; major: string | null; sub: string | null; taskIds: string[]; sameName: number; goal: { goalId: string; title: string; guessed: boolean } | null; goalCount: number };
const item = (title: string, count: number, minutes: number, major: string | null, more: Partial<Item> = {}): Item =>
  ({ title, count, minutes, major, sub: null, taskIds: [`${title}-1`, `${title}-2`], sameName: 1, goal: null, goalCount: more.goal ? 1 : 0, ...more });

const run = item('晨跑', 6, 180, 'health');
const stretch = item('拉伸', 4, 60, 'health', { goal: { goalId: '31', title: '跑完 10 公里', guessed: true } });
const patterns = item('读设计模式', 5, 720, 'growth', { sub: '技术类', sameName: 7 });
const unsorted = item('整理阳台', 1, 0, null);

const view = (pending = 1) => ({
  period: '2026-12',
  shared: 0,
  total: { count: 16, minutes: 960, untimed: 1 },
  pending,
  estimatedPoints: 2,
  goals: [{ goalId: '31', title: '跑完 10 公里', level: 2, count: 10, minutes: 240, items: [{ ...run, goal: { goalId: '31', title: '跑完 10 公里', guessed: false }, goalCount: 1 }, stretch] }],
  others: [{ major: 'growth', count: 5, minutes: 720, items: [patterns] }, { major: null, count: 1, minutes: 0, items: [unsorted] }],
  categories: [
    { major: 'health', count: 10, minutes: 240, items: [run, stretch] },
    { major: 'growth', count: 5, minutes: 720, items: [patterns] },
    { major: null, count: 1, minutes: 0, items: [unsorted] },
  ],
  subs: { growth: ['技术类', '语言'] },
  majors: ['宠物'],
});

const month = (period: string) => ({
  view: 'month', period, previous: period === '2026-12' ? '2026-11' : null, next: period === '2026-12' ? null : '2026-12', planned: 24, done: 18, percent: 75,
  periods: [{ period: 'morning', planned: 11, done: 9, percent: 81 }], postponed: [], goals: [], goalCounts: { total: 0, achieved: 0, unconfirmed: 0 },
});

let current: () => Response | Promise<Response>; // GET /review-categories
let classify: () => Response | Promise<Response>;
let write: (path: string) => Response | Promise<Response>; // label、goal
let balanceReads: number;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async () => {
  render(<MemoryRouter initialEntries={['/review']}><App /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const held = () => {
  let done!: (r: Response) => void;
  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
};
const sent = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => (init?.method ?? 'GET') === method && new URL(url, 'http://x').pathname === `/api/review-categories${path}`);
const bodies = (method: string, path: string) => sent(method, path).map(([, init]) => JSON.parse(init.body));
const block = () => document.querySelector<HTMLElement>('.cats');
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const query = (name: string | RegExp) => screen.queryByRole('button', { name });
const rows = () => [...document.querySelectorAll('.cats .cathead')].map((x) => x.querySelector('.catline')!.textContent);
const items = () => [...document.querySelectorAll('.cats .catitem .grow')].map((x) => [...x.childNodes].map((n) => n.textContent).join('|'));
const widths = () => [...document.querySelectorAll<HTMLElement>('.cats .meter i')].map((x) => x.style.width);

beforeEach(() => {
  localStorage.clear();
  setLang('zh', true);
  current = () => json(view());
  classify = () => json(view(0));
  write = () => json({ success: true });
  balanceReads = 0;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    const at = new URL(url, 'http://x');
    if (at.pathname === '/api/users/me') {
      return json({
        id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
      });
    }
    if (at.pathname === '/api/tasks/review') return json(month(at.searchParams.get('period') ?? '2026-12'));
    if (at.pathname === '/api/review-advice') return json({ advice: null });
    if (at.pathname === '/api/review-categories') return current();
    if (at.pathname === '/api/review-categories/classify') return classify();
    if (at.pathname.startsWith('/api/review-categories/')) return write(at.pathname);
    if (at.pathname === '/api/billing/quota') { balanceReads++; return json({ balance: 128, estimatedReplies: 64 }); }
    return json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('复盘页：时间花在哪', () => {
  it('放在目标之后、时段之前；默认按目标，每组一行和横条，默认收起', async () => {
    await open();
    expect([...document.querySelectorAll('.review h3')].map((x) => x.textContent)).toEqual(['这个月的目标', '时间花在哪', '什么时候最容易做完', '秘书的建议']);
    expect(sent('GET', '')[0][0]).toContain('period=2026-12');
    const text = document.body.textContent;
    expect(text).toContain('打勾 16 件 · 16 小时，按计划时长算');
    expect(text).toContain('1 件没写时长，只计件数');
    expect(button('按目标').getAttribute('aria-pressed')).toBe('true');
    expect(rows()).toEqual(['跑完 10 公里月目标10 件 · 4 小时', '学习成长5 件 · 12 小时', '还没归类1 件']);
    expect(widths()).toEqual(['33%', '100%', '0%']);
    expect(items()).toEqual([]);
  });

  it('点开列事，再点收起；按目标看带大类名，猜的带标记和按钮，没归类的没有「改分类」', async () => {
    await open();
    await click(button(/^跑完 10 公里/));
    expect(button(/^跑完 10 公里/).getAttribute('aria-expanded')).toBe('true');
    expect(items()).toEqual(['晨跑|6 件 · 3 小时 · 健康', '拉伸|4 件 · 1 小时 · 健康|AI 猜的']);
    expect(screen.getAllByRole('button', { name: '改分类' })).toHaveLength(2);
    expect(button('对')).toBeTruthy();
    expect(button('不对')).toBeTruthy();
    await click(button(/^还没归类/));
    expect(items()[2]).toBe('整理阳台|1 件');
    expect(screen.getAllByRole('button', { name: '改分类' })).toHaveLength(2);
    await click(button(/^跑完 10 公里/));
    expect(items()).toEqual(['整理阳台|1 件']);
  });

  it('按分类看：固定顺序的大类，带小类，不带大类名', async () => {
    await open();
    await click(button('按分类'));
    expect(rows()).toEqual(['健康10 件 · 4 小时', '学习成长5 件 · 12 小时', '还没归类1 件']);
    await click(button(/^学习成长/));
    expect(items()).toEqual(['读设计模式|5 件 · 12 小时 · 技术类']);
  });

  it('按分类看：AI 猜的那一行写出猜的是哪个目标；自己归的不写', async () => {
    await open();
    await click(button('按分类'));
    await click(button(/^健康/));
    expect(items()).toEqual(['晨跑|6 件 · 3 小时', '拉伸|4 件 · 1 小时 · 跑完 10 公里|AI 猜的']);
  });

  it.each([
    ['zh', '有 2 件事同时算在几个目标里，所以各目标加起来会比总时间多', '按目标', '按分类'],
    ['en', '2 tasks count toward more than one goal, so the goals add up to more than the total time', 'By goal', 'By category'],
  ] as const)('%s：有事算在几个目标里时按目标看多一句，按分类看不写', async (lang, note, byGoal, byCategory) => {
    setLang(lang, true);
    current = () => json({ ...view(), shared: 2 });
    await open();
    expect(block()!.textContent).toContain(note);
    await click(button(byCategory));
    expect(block()!.textContent).not.toContain(note);
    await click(button(byGoal));
    expect(block()!.textContent).toContain(note);
  });

  it.each([[0], [undefined]])('shared 是 %s：不写那一句', async (shared) => {
    current = () => json({ ...view(), shared });
    await open();
    expect(block()!.textContent).not.toContain('同时算在几个目标里');
  });

  it.each([
    ['zh', '按分类', /^健康/, '跑完 10 公里 等 3 个'],
    ['en', 'By category', /^Health/, '跑完 10 公里 (3 goals)'],
  ] as const)('%s：按分类看，目标有几个的行写第一个加个数', async (lang, tab, head, expected) => {
    setLang(lang, true);
    const many = { ...run, goal: { goalId: '31', title: '跑完 10 公里', guessed: false }, goalCount: 3 };
    current = () => json({ ...view(), categories: [{ major: 'health', count: 6, minutes: 180, items: [many] }] });
    await open();
    await click(button(tab));
    await click(button(head));
    expect(items()[0].endsWith(`· ${expected}`)).toBe(true);
  });

  it('时长：小时加分钟；列出的组全是 0 分钟时横条按件数', async () => {
    current = () => json({
      ...view(0), total: { count: 4, minutes: 90, untimed: 0 }, goals: [],
      others: [{ major: 'chores', count: 3, minutes: 0, items: [] }, { major: 'other', count: 1, minutes: 0, items: [] }],
    });
    await open();
    expect(document.body.textContent).toContain('打勾 4 件 · 1 小时 30 分钟，按计划时长算');
    expect(document.body.textContent).not.toContain('没写时长');
    expect(widths()).toEqual(['100%', '33%']);
  });

  it.each([
    ['zh', '打勾 2 件', '还没归类2 件'],
    ['en', '2 checked off', 'Not sorted yet2 done'],
  ] as const)('%s：时长是 0 的合计和组只写件数', async (lang, total, row) => {
    setLang(lang, true);
    current = () => json({ ...view(0), total: { count: 2, minutes: 0, untimed: 0 }, goals: [], others: [{ major: null, count: 2, minutes: 0, items: [] }] });
    await open();
    expect(block()!.querySelector('.weak')!.textContent).toBe(total);
    expect(rows()).toEqual([row]);
  });

  it.each([
    ['这一期没有打勾的事', () => json({ ...view(0), total: { count: 0, minutes: 0, untimed: 0 } })],
    ['旧服务端没有接口', () => json({ message: 'Cannot GET' }, 404)],
  ])('%s：整块不显示', async (_name, response) => {
    current = response;
    await open();
    expect(document.body.textContent).not.toContain('时间花在哪');
    expect(document.body.textContent).toContain('什么时候最容易做完');
  });

  it('取不到：写原因，能重试', async () => {
    current = () => json({ message: '服务器开小差了' }, 500);
    await open();
    expect(block()!.textContent).toContain('服务器开小差了');
    current = () => json(view());
    await click(button('重试'));
    expect(rows()).toHaveLength(3);
  });

  it('没有待归类的：没有按钮和说明', async () => {
    current = () => json(view(0));
    await open();
    expect(query(/^AI 归类/)).toBeNull();
    expect(document.body.textContent).not.toContain('发给 AI');
  });

  it('AI 归类：接着请求直到归完，写还剩几件，每批刷新这一块和余额', async () => {
    current = () => json(view(52));
    const first = held(), second = held();
    let calls = 0;
    classify = () => (++calls === 1 ? first.reply : second.reply);
    await open();
    expect(document.body.textContent).toContain('会把这些事和目标的标题发给 AI。这次大约扣 2 点；归过的不再扣，新定了目标才会重对一遍。');
    const reads = balanceReads;
    await click(button('AI 归类（还有 52 件）'));
    expect(button('归类中，还剩 52 件').disabled).toBe(true);
    // 组多了按钮会被顶出屏幕：标题下面也写一遍进度，读屏只念按钮那一处
    const progress = () => block()!.querySelector('h3 + [aria-hidden="true"]')?.textContent;
    expect(progress()).toBe('归类中，还剩 52 件');
    // 和服务端一样：归好一批就存下了，这期间再读到的也是新的
    const saved = { ...view(12), total: { count: 17, minutes: 960, untimed: 0 } };
    current = () => json(saved);
    await first.done(json(saved));
    expect(button('归类中，还剩 12 件').disabled).toBe(true);
    expect(progress()).toBe('归类中，还剩 12 件');
    expect(document.body.textContent).toContain('打勾 17 件');
    expect(balanceReads).toBeGreaterThan(reads);
    current = () => json(view(0));
    await second.done(json(view(0)));
    expect(bodies('POST', '/classify')).toEqual([{ period: '2026-12' }, { period: '2026-12' }]);
    expect(query(/^(AI 归类|归类中)/)).toBeNull();
    expect(block()!.textContent).not.toContain('归类中');
  });

  it('待归类没有变少：停下，按钮还能点', async () => {
    current = () => json(view(5));
    classify = () => json(view(5));
    await open();
    await click(button('AI 归类（还有 5 件）'));
    expect(sent('POST', '/classify')).toHaveLength(1);
    expect(button('AI 归类（还有 5 件）').disabled).toBe(false);
  });

  it('归类请求带 60 秒超时', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    await open();
    await click(button('AI 归类（还有 1 件）'));
    expect(timeout).toHaveBeenCalledWith(60_000);
    expect(sent('POST', '/classify')[0][1].signal).toBe(timeout.mock.results[0].value);
    timeout.mockRestore();
  });

  it('换了周期就停，不接着请求，晚到的结果不带过去', async () => {
    current = () => json(view(52));
    const first = held();
    classify = () => first.reply;
    await open();
    await click(button('AI 归类（还有 52 件）'));
    await click(button('上个月'));
    const reads = balanceReads;
    await first.done(json(view(12)));
    expect(sent('POST', '/classify')).toHaveLength(1);
    expect(button('AI 归类（还有 52 件）').disabled).toBe(false);
    expect(balanceReads).toBeGreaterThan(reads); // 点数已经扣了
  });

  it('点数不够：写服务端的原因，给充值入口', async () => {
    classify = () => json({ code: 'INSUFFICIENT_CREDITS', message: '点数不足，请先充值' }, 402);
    await open();
    await click(button('AI 归类（还有 1 件）'));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('点数不足，请先充值');
    expect(within(alert).getByRole('link', { name: '充值' }).getAttribute('href')).toBe('/billing');
    expect(button('AI 归类（还有 1 件）').disabled).toBe(false);
  });

  it.each([[409, '另一处正在归类'], [502, '没归成，没有扣点']])('%i：写服务端的原因，不给充值入口；再点时原因收起', async (status, message) => {
    classify = () => json({ message }, status);
    await open();
    await click(button('AI 归类（还有 1 件）'));
    expect(screen.getByRole('alert').textContent).toBe(message);
    classify = () => json(view(0));
    await click(button('AI 归类（还有 1 件）'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('认可 AI 猜的目标：发这几件任务，然后重取', async () => {
    await open();
    await click(button(/^跑完 10 公里/));
    const reads = sent('GET', '').length;
    await click(button('对'));
    expect(bodies('POST', '/goal')).toEqual([{ taskIds: ['拉伸-1', '拉伸-2'], goalId: '31', accept: true }]);
    expect(sent('GET', '').length).toBe(reads + 1);
  });

  it('否掉：accept 为 false；没成功写原因', async () => {
    write = () => json({ message: '目标不对' }, 400);
    await open();
    await click(button(/^跑完 10 公里/));
    await click(button('不对'));
    expect(bodies('POST', '/goal')).toEqual([{ taskIds: ['拉伸-1', '拉伸-2'], goalId: '31', accept: false }]);
    expect(screen.getByRole('alert').textContent).toBe('目标不对');
  });

  it('改分类：自带的大类、自己的大类、「新大类」单选，小类可填，保存后关掉并重取', async () => {
    await open();
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    const dialog = within(screen.getByRole('dialog', { name: '改分类' }));
    expect(dialog.getAllByRole('radio').map((x) => x.parentElement!.textContent))
      .toEqual(['工作', '学习成长', '健康', '心理', '家庭', '社交', '理财', '生活事务', '兴趣休闲', '其他', '宠物', '新大类']);
    expect((dialog.getByRole('radio', { name: '学习成长' }) as HTMLInputElement).checked).toBe(true);
    expect(dialog.queryByPlaceholderText('起个名字')).toBeNull();
    const sub = dialog.getByLabelText('小类（可不填）') as HTMLInputElement;
    expect(sub.value).toBe('技术类');
    expect(sub.maxLength).toBe(20);
    expect(screen.getByRole('dialog').textContent).toContain('同名的 7 件会一起改。');
    await click(dialog.getByRole('radio', { name: '家庭' }));
    fireEvent.change(sub, { target: { value: '  ' } });
    const reads = sent('GET', '').length;
    await click(dialog.getByRole('button', { name: '保存' }));
    expect(bodies('PUT', '/label')).toEqual([{ taskId: '读设计模式-1', major: 'family', sub: null }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent('GET', '').length).toBe(reads + 1);
  });

  it.each([
    ['zh', '按分类', '改分类', '以后同名的事也照这个归。', '同名的 3 件会一起改。'],
    ['en', 'By category', 'Change category', 'Future ones with this name will follow this too.', 'All 3 with this name will change.'],
  ] as const)('%s：同名的只有一件时说以后照这个归，多件时说一起改几件', async (lang, tab, change, one, many) => {
    setLang(lang, true);
    current = () => json({ ...view(), categories: [{ major: 'health', count: 9, minutes: 240, items: [run, { ...stretch, sameName: 3 }] }] });
    await open();
    await click(button(tab));
    await click(button(lang === 'zh' ? /^健康/ : /^Health/));
    const buttons = screen.getAllByRole('button', { name: change });
    await click(buttons[0]);
    expect(screen.getByRole('dialog').textContent).toContain(one);
    await click(button(lang === 'zh' ? '取消' : 'Cancel'));
    await click(screen.getAllByRole('button', { name: change })[1]);
    expect(screen.getByRole('dialog').textContent).toContain(many);
  });

  it('改分类：换了大类就清空小类，换回原来的再填回', async () => {
    await open();
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    const sub = screen.getByLabelText('小类（可不填）') as HTMLInputElement;
    for (const other of ['家庭', '新大类']) {
      await click(screen.getByRole('radio', { name: other }));
      expect(sub.value).toBe('');
      await click(screen.getByRole('radio', { name: '学习成长' }));
      expect(sub.value).toBe('技术类');
    }
    await click(screen.getByRole('radio', { name: '宠物' }));
    await click(button('保存'));
    expect(bodies('PUT', '/label')).toEqual([{ taskId: '读设计模式-1', major: '宠物', sub: null }]);
  });

  it('改分类：选一个自己的大类，发它的名字', async () => {
    await open();
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    await click(screen.getByRole('radio', { name: '宠物' }));
    await click(button('保存'));
    expect(bodies('PUT', '/label')).toEqual([{ taskId: '读设计模式-1', major: '宠物', sub: null }]);
  });

  it('改分类：新大类要起名字，没起不能保存', async () => {
    await open();
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    await click(screen.getByRole('radio', { name: '新大类' }));
    const name = screen.getByPlaceholderText('起个名字') as HTMLInputElement;
    expect(name.maxLength).toBe(20);
    expect(button('保存').disabled).toBe(true);
    fireEvent.change(name, { target: { value: '   ' } });
    expect(button('保存').disabled).toBe(true);
    fireEvent.change(name, { target: { value: ' 园艺 ' } });
    await click(button('保存'));
    expect(bodies('PUT', '/label')).toEqual([{ taskId: '读设计模式-1', major: '园艺', sub: null }]);
  });

  it('自己起的大类照原样显示，不当网页内容；和内置属性同名也不出错', async () => {
    const odd = item('喂猫', 1, 10, 'constructor'), tagged = item('浇花', 1, 5, '<b>园艺</b>');
    current = () => json({ ...view(0), categories: [{ major: 'constructor', count: 1, minutes: 10, items: [odd] }, { major: '<b>园艺</b>', count: 1, minutes: 5, items: [tagged] }] });
    await open();
    await click(button('按分类'));
    expect(rows()).toEqual(['constructor1 件 · 10 分钟', '<b>园艺</b>1 件 · 5 分钟']);
    await click(button(/^constructor/));
    await click(button('改分类'));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('保存还没回来就取消：回来以后照样重取，不关掉后来打开的对话框', async () => {
    const saving = held();
    write = () => saving.reply;
    await open();
    await click(button('按分类'));
    await click(button(/^健康/));
    await click(screen.getAllByRole('button', { name: '改分类' })[0]);
    await click(button('保存'));
    await click(button('取消'));
    await click(screen.getAllByRole('button', { name: '改分类' })[1]);
    const reads = sent('GET', '').length;
    await saving.done(json({ success: true }));
    expect(sent('GET', '').length).toBe(reads + 1);
    expect(screen.getByRole('dialog').textContent).toContain('拉伸');
  });

  it('之后读到的内容变了：上次没归成的原因收起', async () => {
    classify = () => json({ message: '另一处正在归类' }, 409);
    await open();
    await click(button('AI 归类（还有 1 件）'));
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    current = () => json(view(0));
    await click(button('保存'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('归类中点一下已经选中的周期切换：不重新开始，接着归', async () => {
    current = () => json(view(52));
    const first = held();
    let calls = 0;
    classify = () => (++calls === 1 ? first.reply : json(view(0)));
    await open();
    await click(button('AI 归类（还有 52 件）'));
    await click(button('月'));
    expect(button('归类中，还剩 52 件').disabled).toBe(true);
    await first.done(json(view(12)));
    expect(sent('POST', '/classify')).toHaveLength(2);
  });

  it('改分类没成功：对话框里写原因，能取消', async () => {
    write = () => json({ message: '任务不存在' }, 404);
    await open();
    await click(button('按分类'));
    await click(button(/^学习成长/));
    await click(button('改分类'));
    await click(button('保存'));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe('任务不存在');
    await click(button('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('英文', async () => {
    setLang('en', true);
    current = () => json(view(3));
    await open();
    await click(button(/^跑完 10 公里/));
    const text = block()!.textContent!;
    for (const x of ['16 checked off · 16 h, by planned length', '1 without a length, counted only', 'By goal', 'By category', 'Month goal', '10 · 4 h', 'Learning', 'Not sorted yet',
      '6 · 3 h · Health', 'AI guess', 'Yes', 'No', 'Change category', 'Sort with AI (3 left)', 'Sends these task and goal titles to the AI. This will cost about 2 point(s). Sorted ones aren\'t charged again, unless you\'ve set a new goal.']) expect(text).toContain(x);
    expect(document.body.textContent).toContain('Where the time went');
  });
});
