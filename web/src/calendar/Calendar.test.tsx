import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { ChatProvider } from '../chat/store';
import { setLang } from '../i18n';
import { AppNav } from '../nav/AppNav';
import { Home } from '../pages/Home';
import { TaskPage } from '../pages/TaskPage';
import { Task, User } from '../types';
import { MemoryRouter } from '../testRouter';

const user = { id: 'u1', nickname: 'Curry', assistantName: '小白', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
const task = (extra: Partial<Task> = {}): Task => ({
  id: '1', level: 4, title: '部门周会', description: null, periodStart: '2026-12-24', periodEnd: '2026-12-24',
  startTime: '10:00:00', endTime: '11:00:00', estimatedDurationMin: 60, status: 1, ...extra,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fail = () => json({ message: '服务器开小差了' }, 500);

type Handler = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;
let override: Handler;
let tasks: Task[];
let marks: Record<string, number>;
const fetchMock = vi.fn();
const calls = (method: string, part: string) =>
  fetchMock.mock.calls.filter((c) => (c[1].method ?? 'GET') === method && c[0].includes(part));

// 手动控制某个请求何时返回
function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => { resolve = r; });
  return { promise, resolve: async (r: Response) => { await act(async () => resolve(r)); } };
}

let wide: boolean;
let mediaListeners: Set<() => void>;
const resizeTo = async (value: boolean) => { wide = value; await act(async () => mediaListeners.forEach((f) => f())); };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 24, 8));
  localStorage.clear();
  setLang('zh', false);
  wide = true;
  tasks = [task()];
  marks = { '2026-12-24': 1 };
  override = () => undefined;
  mediaListeners = new Set();
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return wide; },
    addEventListener: (_: string, f: () => void) => mediaListeners.add(f),
    removeEventListener: (_: string, f: () => void) => mediaListeners.delete(f),
  }));
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    const special = override(url, init);
    if (special) return special;
    const method = init.method ?? 'GET';
    if (url.startsWith('/api/billing')) return json({ balance: 10 });
    if (url.startsWith('/api/chat')) {
      return method === 'POST' ? new Response('data: {"type":"done"}\n\n') : json([]);
    }
    if (url.includes('calendar-marks')) return json({ marks });
    if (url.startsWith('/api/tasks?date=')) return json({ tasks: url.endsWith('2026-12-24') ? tasks : [] });
    if (method !== 'GET') return json({ success: true });
    return json({ ...tasks[0], ancestors: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

let account = 0;
const show = async (path: string | string[] = '/', extra: Partial<User> = {}) => {
  const me = { ...user, ...extra, id: `u${++account}` }; // 主页按账号记住位置，每个用例换一个账号
  const entries = [path].flat();
  const view = render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <ChatProvider>
        <Routes>
          <Route path="/" element={<><AppNav user={me} /><Home user={me} /></>} />
          <Route path="/task/:id" element={<TaskPage user={me} />} />
          <Route path="/elsewhere" element={<p>别处</p>} />
        </Routes>
      </ChatProvider>
    </MemoryRouter>,
  );
  await act(async () => {});
  return view;
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const box = () => screen.getByRole('checkbox') as HTMLInputElement;
const cell = (n: string) => screen.getByRole('button', { name: n });
const dots = (n: string) => cell(n).querySelector('i')!.textContent;
const remove = () => screen.getByRole('button', { name: '删除' });
const say = async (text: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await click(screen.getByRole('button', { name: '发送' }));
};
const sentContext = () => JSON.parse(calls('POST', '/chat/messages')[0][1].body).context;

describe('当天任务', () => {
  it('时间只显示到分钟，并显示进度', async () => {
    await show();
    expect(screen.getByText('10:00-11:00 · 约60分钟')).toBeTruthy();
    expect(screen.getByText('0 / 1 项已完成')).toBeTruthy();
  });

  it('勾选立即显示新状态，失败回退并提示', async () => {
    const patch = deferred();
    override = (_, init) => (init.method === 'PATCH' ? patch.promise : undefined);
    await show();
    await click(box());
    expect(box().checked).toBe(true);
    await patch.resolve(fail());
    expect(box().checked).toBe(false);
    expect(screen.getByText('服务器开小差了')).toBeTruthy();
  });

  it('勾选成功但重取失败时不退回旧状态', async () => {
    await show();
    override = (url, init) => (init.method === 'GET' && url.includes('/tasks') ? fail() : undefined);
    await click(box());
    expect(box().checked).toBe(true);
  });

  it('勾选成功后以服务端新数据为准', async () => {
    await show();
    override = (_, init) => { if (init.method === 'PATCH') tasks = [task({ status: 2 })]; return undefined; };
    await click(box());
    expect(box().checked).toBe(true);
    expect(screen.getByText('1 / 1 项已完成')).toBeTruthy();
    tasks = [task()]; // 对话里撤销了
    override = () => undefined;
    await say('撤销');
    expect(box().checked).toBe(false);
  });

  it('删除立即消失，失败恢复并提示', async () => {
    const del = deferred();
    override = (_, init) => (init.method === 'DELETE' ? del.promise : undefined);
    await show();
    await click(remove());
    expect(screen.queryByText('部门周会')).toBeNull();
    await del.resolve(fail());
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(screen.getByText('服务器开小差了')).toBeTruthy();
  });

  describe('双击', () => {
    // 浏览器给的 detail 是同一处连点的第几下；用键盘按的是 0
    const tap = async (el: Element, detail: number) => { await act(async () => { fireEvent.click(el, { detail }); }); };
    const deleted = () => calls('DELETE', '/tasks/').map((c) => c[0]);
    beforeEach(() => {
      tasks = ['第一条', '第二条', '第三条'].map((title, i) => task({ id: String(i + 1), title }));
      override = (url, init) => {
        if (init.method === 'DELETE') tasks = tasks.filter((x) => !url.endsWith(`/${x.id}`));
        return undefined;
      };
    });
    const first = () => screen.getAllByRole('button', { name: '删除' })[0];

    it('双击第一条的「删除」：只删这一条，顶上来的那条还在；过一会儿再点、用键盘按都照常删', async () => {
      await show();
      await tap(first(), 1);
      expect(screen.queryByText('第一条')).toBeNull();
      await tap(first(), 2); // 下一条已经顶到了鼠标下面
      expect(deleted()).toEqual(['/api/tasks/1']);
      expect(screen.getByText('第二条')).toBeTruthy();
      expect(screen.getByText('第三条')).toBeTruthy();
      await tap(first(), 1);
      await tap(first(), 0);
      expect(deleted()).toEqual(['/api/tasks/1', '/api/tasks/2', '/api/tasks/3']);
    });
    it('勾选框不一样：第二下照旧把第一下取消', async () => {
      tasks = [task()];
      override = (_, init) => {
        if (init.method === 'PATCH') tasks = [task({ status: JSON.parse(init.body as string).completed ? 2 : 1 })];
        return undefined;
      };
      await show();
      await tap(box(), 1);
      expect(box().checked).toBe(true);
      await tap(box(), 2);
      expect(box().checked).toBe(false);
      expect(calls('PATCH', '/completion').map((c) => JSON.parse(c[1].body))).toEqual([{ completed: true }, { completed: false }]);
    });
  });

  it('任务已经不在时保持删除', async () => {
    override = (url, init) => {
      if (init.method === 'DELETE') return json({ message: '任务不存在', code: 'task_not_found' }, 404);
      return init.method === 'GET' && url.includes('/tasks') && calls('DELETE', '/tasks').length ? fail() : undefined;
    };
    await show();
    await click(remove());
    expect(screen.queryByText('部门周会')).toBeNull();
    expect(screen.queryByText('任务不存在')).toBeNull();
  });

  it('删除后在对话里撤销，任务回来', async () => {
    await show();
    override = (url, init) => (init.method === 'GET' && url.includes('/tasks') ? fail() : undefined);
    await click(remove());
    override = () => undefined;
    await say('撤销');
    expect(screen.getByText('部门周会')).toBeTruthy();
  });

  it('已取消的任务没有勾选框', async () => {
    tasks = [task({ status: 3 })];
    await show();
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  // 现在是 12 月 24 日 08:00
  describe('没打勾的看得出是哪一种', () => {
    const late = { startTime: '07:00:00', endTime: '07:30:00' };
    it.each([
      ['Scenario 过了点没打勾', late, 'unconfirmed', true],
      ['正在进行', { startTime: '07:00:00', endTime: '09:00:00' }, 'inProgress', false],
      ['还没开始', {}, 'notStarted', false],
      ['没定时间的，今天还不算过', { startTime: null, endTime: null }, 'inProgress', false],
    ] as const)('%s', async (_, extra, kind, written) => {
      tasks = [task(extra)];
      await show();
      expect(box().classList.contains(kind)).toBe(true);
      expect(screen.queryByText(/未确认/) !== null).toBe(written);
    });
    it('打了勾的、已取消的不写「未确认」；刚勾上就不写了', async () => {
      tasks = [task({ ...late, status: 2 }), task({ ...late, id: '2', title: '取消了的', status: 3 })];
      await show();
      expect(screen.queryByText(/未确认/)).toBeNull();
      expect(box().className.trim()).toBe('check');
      cleanup();
      tasks = [task(late)];
      override = (_, init) => { if (init.method === 'PATCH') tasks = [task({ ...late, status: 2 })]; return undefined; };
      await show();
      await click(box());
      expect(screen.queryByText(/未确认/)).toBeNull();
      expect(box().className.trim()).toBe('check');
    });
  });

  it('取消打勾，还没重取到新数据：马上按没打勾显示，过了点的写「未确认」', async () => {
    tasks = [task({ startTime: '07:00:00', endTime: '07:30:00', status: 2 })];
    const patch = deferred();
    override = (_, init) => (init.method === 'PATCH' ? patch.promise : undefined);
    await show();
    await click(box());
    expect(box().classList.contains('unconfirmed')).toBe(true);
    expect(screen.getByText(/未确认/)).toBeTruthy();
    await patch.resolve(json({ success: true }));
  });

  it('只有开始时间的，只写开始', async () => {
    tasks = [task({ endTime: null })];
    await show();
    expect(screen.getByText('10:00 · 约60分钟')).toBeTruthy();
  });

  it('取回失败显示原因和重试，不显示成没有任务', async () => {
    override = (url) => (url.includes('/tasks') ? fail() : undefined);
    await show();
    expect(screen.getByText('服务器开小差了')).toBeTruthy();
    expect(screen.queryByText(/暂无安排/)).toBeNull();
    override = () => undefined;
    await click(screen.getByRole('button', { name: '重试' }));
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(dots('24')).toBe('•');
  });

  it('换日期后旧日期迟到的结果不显示', async () => {
    const late = deferred();
    override = (url) => (url.endsWith('date=2026-12-24') ? late.promise : undefined);
    await show();
    await click(screen.getByRole('button', { name: '25' }));
    await late.resolve(json({ tasks }));
    expect(screen.queryByText('部门周会')).toBeNull();
    expect(screen.getByText(/暂无安排/)).toBeTruthy();
  });

  it('同一天较早发出的请求迟到时不盖掉较新的结果', async () => {
    const first = deferred();
    let n = 0;
    override = (url) => (url.includes('date=') && ++n === 1 ? first.promise : undefined);
    await show();
    await say('加一个'); // 回复结束触发第二次取数
    await first.resolve(json({ tasks: [] }));
    expect(screen.getByText('部门周会')).toBeTruthy();
  });

  it('圆点：一条 1 个、两条 2 个、三条及以上 3 个', async () => {
    marks = { '2026-12-03': 1, '2026-12-10': 2, '2026-12-18': 3, '2026-12-19': 8 };
    await show();
    expect(['3', '10', '18', '19', '20'].map(dots)).toEqual(['•', '••', '•••', '•••', '']);
  });

  it('标出今天：选中别的日期还看得出，读屏也念得出；翻到别的月份就没有', async () => {
    await show();
    await click(cell('30'));
    expect(cell('24').className).toBe('today');
    expect(cell('24').getAttribute('aria-current')).toBe('date');
    expect(cell('30').className).toBe('on');
    expect(cell('30').getAttribute('aria-current')).toBeNull();
    await click(screen.getByRole('button', { name: '下个月' }));
    expect(document.querySelector('.today')).toBeNull();
  });

  it('快速翻月时迟到的打点不串月', async () => {
    const january = deferred();
    override = (url) => (url.endsWith('month=2027-01') ? january.promise : undefined);
    await show();
    await click(screen.getByRole('button', { name: '下个月' }));
    marks = {};
    await click(screen.getByRole('button', { name: '下个月' }));
    await january.resolve(json({ marks: { '2027-01-05': 1 } }));
    expect(screen.getByText('2027年2月')).toBeTruthy();
    expect(document.querySelector('.grid')!.textContent).not.toContain('•');
  });
});

describe('主页和聊天', () => {
  it('宽屏带选中日期，回复结束后重取当天和打点', async () => {
    await show();
    await click(screen.getByRole('button', { name: '30' }));
    const day = calls('GET', 'date=2026-12-30').length;
    const month = calls('GET', 'calendar-marks').length;
    await say('加一个 19 点的健身');
    expect(sentContext()).toEqual({ type: 'calendar', date: '2026-12-30' });
    expect(calls('GET', 'date=2026-12-30').length).toBe(day + 1);
    expect(calls('GET', 'calendar-marks').length).toBe(month + 1);
  });

  it('窄屏默认聊天，不带上下文', async () => {
    wide = false;
    await show();
    expect(screen.queryByText('部门周会')).toBeNull();
    await say('你好');
    expect(sentContext()).toBeUndefined();
    await click(screen.getByRole('link', { name: '日历' }));
    expect(screen.getByText('部门周会')).toBeTruthy();
  });

  describe('窄屏「日历」标签底部的聊天框', () => {
    const msgs = () => document.querySelector('.msgs');
    const toggle = (name: string) => screen.queryByRole('button', { name });
    const history = [{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }];
    beforeEach(() => {
      wide = false;
      override = (url, init) => (url.startsWith('/api/chat') && init.method !== 'POST' ? json(history) : undefined);
    });
    const openDay = async (n: string) => { await show(); await click(screen.getByRole('link', { name: '日历' })); await click(cell(n)); };

    it('Scenario 在日历标签里说话：平时只有输入框，发送后在上方展开，带着选中的那天；可以收起', async () => {
      await openDay('30');
      expect(msgs()).toBeNull();
      expect(screen.getByRole('textbox').getAttribute('placeholder')).toBe('跟秘书说说这一天…');
      await say('加一个 19 点的健身');
      expect(sentContext()).toEqual({ type: 'calendar', date: '2026-12-30' });
      expect(msgs()!.textContent).toContain('加一个 19 点的健身');
      expect(cell('30')).toBeTruthy(); // 月历还在
      await click(toggle('收起对话')!);
      expect(msgs()).toBeNull();
      expect(screen.getByRole('textbox')).toBeTruthy();
    });

    it('发出一句展开以后，光标还在输入框里，可以接着打；收起也一样', async () => {
      await openDay('24');
      const box = screen.getByRole('textbox');
      // 和真浏览器一样：按下按钮时没拦住，光标就被它抢走，手机键盘也收起来
      const press = async (el: HTMLElement) => { if (fireEvent.mouseDown(el)) el.focus(); await click(el); };
      box.focus();
      fireEvent.change(box, { target: { value: '你好' } });
      await press(screen.getByRole('button', { name: '发送' }));
      expect(msgs()).toBeTruthy();
      expect(document.activeElement).toBe(box);
      await press(toggle('收起对话')!);
      expect(msgs()).toBeNull();
      expect(document.activeElement).toBe(box);
    });

    it('不用发消息也能展开来看；切到别的标签再回来是收起的', async () => {
      await openDay('24');
      await click(toggle('展开对话')!);
      expect(msgs()!.textContent).toContain('早就说过的');
      await click(screen.getByRole('link', { name: '聊天' }));
      await click(screen.getByRole('link', { name: '日历' }));
      expect(msgs()).toBeNull();
    });

    it('「聊天」标签和宽屏没有这个把手', async () => {
      await show();
      expect(toggle('展开对话')).toBeNull();
      await resizeTo(true);
      expect(toggle('展开对话')).toBeNull();
      expect(msgs()).toBeTruthy();
    });

    it('点数为零：收着的时候也看得到横幅', async () => {
      override = (url) => (url.startsWith('/api/billing') ? json({ balance: 0 }) : url.startsWith('/api/chat') ? json(history) : undefined);
      await openDay('24');
      expect(screen.getByText('点数不足，点击充值继续使用')).toBeTruthy();
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
    });

    it.each(['聊天', '展开对话'])('收着时取到的每日卡片不算看过：点「%s」才出来', async (name) => {
      let release!: () => void;
      const cards = new Promise<Response>((r) => { release = () => r(json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }])); });
      override = (url) => (url.endsWith('/daily-cards') ? cards : url.startsWith('/api/chat') ? json(history) : undefined);
      await openDay('24');
      await act(async () => { release(); await new Promise((r) => setTimeout(r)); });
      expect(Object.keys(localStorage).filter((k) => k.startsWith('dailyCards:'))).toEqual([]);
      await click(screen.queryByRole('link', { name }) ?? screen.getByRole('button', { name }));
      expect(msgs()!.textContent).toContain('今天的新闻');
    });
  });

  it('窄屏已经在聊天了，再点一次「聊天」：回到最新消息', async () => {
    wide = false;
    override = (url) => (url.startsWith('/api/chat') ? json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }]) : undefined);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    await show();
    const msgs = document.querySelector('.msgs') as HTMLElement;
    msgs.scrollTop = 100;
    await act(async () => { fireEvent.scroll(msgs); });
    await click(screen.getByRole('link', { name: '聊天' }));
    expect(msgs.scrollTop).toBe(900);
  });

  it('从详情返回时停在原来的标签和日期', async () => {
    wide = false;
    await show();
    await click(screen.getByRole('link', { name: '日历' }));
    await click(screen.getByRole('button', { name: '25' }));
    await click(screen.getByRole('button', { name: '24' }));
    await click(screen.getByRole('link', { name: /部门周会/ }));
    await click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByRole('button', { name: '24' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: '日历' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('任务详情', () => {
  it('显示层级链、日期、状态、描述，聊天带任务上下文', async () => {
    override = (url) => (url === '/api/tasks/1' ? json({
      ...task({ description: '带上周报' }),
      ancestors: [{ id: '9', level: 2, title: '健身', period_start: '2026-12-01' }, task()],
    }) : undefined);
    await show('/task/1');
    expect(screen.getByText('月：健身')).toBeTruthy();
    expect(screen.getByText('12月24日 10:00-11:00 · 约60分钟 · 未开始')).toBeTruthy();
    expect(screen.getByText('带上周报')).toBeTruthy();
    await say('改到下午');
    expect(sentContext()).toEqual({ type: 'task', taskId: '1' });
    expect(calls('GET', '/api/tasks/1')).toHaveLength(2);
  });

  it.each([['2027-01-03', '2027-01-03', '2027年1月3日'], ['2025-12-31', '2025-12-31', '2025年12月31日'], ['2026-12-21', '2026-12-27', '2026年12月21日 – 2026年12月27日']])(
    '不是今年的日期带年份：%s 到 %s', async (periodStart, periodEnd, text) => {
      override = (url) => (url === '/api/tasks/1' ? json({ ...task({ periodStart, periodEnd }), ancestors: [] }) : undefined);
      await show('/task/1');
      expect(document.querySelector('.detail')!.textContent).toContain(`${text} 10:00-11:00`);
    });

  it('Scenario 早上直接打开一条任务：聊天记录在，不冒出问候和每日卡片；之后打开主页照常出现', async () => {
    const asked = () => calls('GET', '/daily-cards').length;
    override = (url, init) => {
      if (url.endsWith('/daily-cards')) return json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }]);
      if (url.endsWith('/tasks/today')) return json({ tasks: [] });
      if (url.startsWith('/api/chat') && init.method !== 'POST') return json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }]);
      return undefined;
    };
    await show('/task/1', { morningGreetingTime: '07:00:00' });
    await act(async () => { await new Promise((r) => setTimeout(r)); });
    expect(screen.getByText('早就说过的')).toBeTruthy();
    expect(screen.queryByText(/早上好/)).toBeNull();
    expect(asked()).toBe(0);
    await click(screen.getByRole('button', { name: '返回' }));
    await act(async () => { await new Promise((r) => setTimeout(r)); });
    expect(screen.getByText(/早上好/)).toBeTruthy();
    expect(screen.getByText('今天的新闻')).toBeTruthy();
  });

  it('周目标没有勾选框和删除', async () => {
    tasks = [task({ level: 3 })];
    await show('/task/1');
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
  });

  it.each([
    ['zh', '加班太多', '2026年12月1日 – 2026年12月31日 · 没做到 · 加班太多'], ['zh', null, '2026年12月1日 – 2026年12月31日 · 没做到'],
    ['en', 'too much overtime', 'Dec 1, 2026 – Dec 31, 2026 · Missed · too much overtime'],
  ] as const)('Scenario 打开没做到的目标（%s，原因：%s）：写明没做到，有原因接在后面', async (lang, outcomeNote, line) => {
    setLang(lang, false);
    tasks = [task({ level: 2, periodStart: '2026-12-01', periodEnd: '2026-12-31', startTime: null, endTime: null, estimatedDurationMin: null, status: 4, outcomeNote })];
    await show('/task/1');
    expect(screen.getByText(line)).toBeTruthy();
  });

  // 退回旧后端期间改过状态的目标，旧代码不清原因
  it('已完成的目标还带着原因：不写原因', async () => {
    tasks = [task({ level: 2, periodStart: '2026-12-01', periodEnd: '2026-12-31', startTime: null, endTime: null, estimatedDurationMin: null, status: 2, outcomeNote: '加班太多' })];
    await show('/task/1');
    expect(screen.getByText('2026年12月1日 – 2026年12月31日 · 已完成')).toBeTruthy();
    expect(screen.queryByText(/加班太多/)).toBeNull();
  });

  it('不存在的任务；直接打开时返回回到主页', async () => {
    override = (url) => (url === '/api/tasks/7' ? json({ error: '任务不存在' }) : undefined);
    await show('/task/7');
    expect(screen.getByText('任务不存在')).toBeTruthy();
    await click(screen.getByRole('button', { name: '返回' }));
    expect(document.querySelector('.appnav')).toBeTruthy();
  });

  it('编号不是数字时直接按不存在处理', async () => {
    await show('/task/abc');
    expect(screen.getByText('任务不存在')).toBeTruthy();
    expect(calls('GET', '/api/tasks/abc')).toHaveLength(0);
    await say('你好');
    expect(sentContext()).toBeUndefined();
  });

  it('取回失败显示原因和重试', async () => {
    override = (url) => (url === '/api/tasks/1' ? fail() : undefined);
    await show('/task/1');
    expect(screen.getByText('服务器开小差了')).toBeTruthy();
    expect(screen.queryByText('任务不存在')).toBeNull();
    override = () => undefined;
    await click(screen.getByRole('button', { name: '重试' }));
    expect(screen.getByText('部门周会')).toBeTruthy();
  });

  it('删除成功后返回上一页', async () => {
    await show(['/elsewhere', '/task/1']);
    await click(remove());
    expect(screen.getByText('别处')).toBeTruthy();
  });

  it('删除失败恢复并提示', async () => {
    override = (_, init) => (init.method === 'DELETE' ? fail() : undefined);
    await show('/task/1');
    await click(remove());
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(screen.getByText('服务器开小差了')).toBeTruthy();
  });

  it('删除途中已经离开，成功后不再跳页', async () => {
    const del = deferred();
    override = (_, init) => (init.method === 'DELETE' ? del.promise : undefined);
    await show(['/elsewhere', '/task/1']);
    await click(remove());
    await click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByText('别处')).toBeTruthy();
    await del.resolve(json({ success: true }));
    expect(screen.getByText('别处')).toBeTruthy();
  });
});

describe('聊天框大小变化', () => {
  it('详情加载后把消息区挤小了，仍停在底部', async () => {
    let resized = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback; }
      observe() {}
      disconnect() {}
    });
    await show('/task/1');
    const msgs = document.querySelector<HTMLElement>('.msgs')!;
    Object.defineProperty(msgs, 'scrollHeight', { value: 500 });
    // 贴底引起的滚动事件可能在高度已经变小之后才到，不能当成用户往上翻
    Object.defineProperty(msgs, 'clientHeight', { value: 100 });
    fireEvent.scroll(msgs);
    act(() => resized());
    expect(msgs.scrollTop).toBe(500);
  });
});

describe('重取和操作失败', () => {
  const failGets = (part: string): Handler => (url, init) => (init.method === 'GET' && url.includes(part) ? fail() : undefined);
  const alerts = () => screen.queryByText('服务器开小差了');

  it('当天任务重取失败：保留旧内容并给出原因和重试', async () => {
    await show();
    override = failGets('date=');
    await say('加一个');
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(alerts()).toBeTruthy();
    override = () => undefined;
    await click(screen.getByRole('button', { name: '重试' }));
    expect(alerts()).toBeNull();
  });

  it('原来是空的，重取失败后不再说暂无安排', async () => {
    tasks = [];
    await show();
    override = failGets('date=');
    await say('加一个');
    expect(alerts()).toBeTruthy();
    expect(screen.queryByText(/暂无安排/)).toBeNull();
  });

  it('打点取不到也给出原因和重试', async () => {
    override = failGets('calendar-marks');
    await show();
    expect(alerts()).toBeTruthy();
    override = () => undefined;
    await click(screen.getByRole('button', { name: '重试' }));
    expect(alerts()).toBeNull();
    expect(dots('24')).toBe('•');
  });

  it('详情重取失败：保留内容并给出原因和重试', async () => {
    await show('/task/1');
    override = failGets('/api/tasks/1');
    await say('改一下');
    expect(screen.getByText('部门周会')).toBeTruthy();
    expect(alerts()).toBeTruthy();
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
  });

  it('请求在途时勾选框和删除不可点', async () => {
    const patch = deferred();
    override = (_, init) => (init.method === 'PATCH' ? patch.promise : undefined);
    await show();
    await click(box());
    expect(box().disabled).toBe(true);
    expect((remove() as HTMLButtonElement).disabled).toBe(true);
    await patch.resolve(json({}));
    expect(box().disabled).toBe(false);
    expect((remove() as HTMLButtonElement).disabled).toBe(false);
  });

  it('第二次操作失败时退回上一次成功的状态', async () => {
    await show();
    override = failGets('/tasks');
    await click(box()); // 成功，重取失败，仍显示已完成
    override = (url, init) => (init.method === 'PATCH' || url.includes('/tasks') && init.method === 'GET' ? fail() : undefined);
    await click(box());
    expect(box().checked).toBe(true);
  });

  it('操作失败后重取一次；数据没变时提示保留，数据变了提示消失', async () => {
    override = (_, init) => (init.method === 'PATCH' ? json({ message: '没改成' }, 500) : undefined);
    await show();
    const before = calls('GET', 'date=').length;
    await click(box());
    expect(calls('GET', 'date=').length).toBe(before + 1);
    expect(screen.getByText('没改成')).toBeTruthy();
    tasks = [task({ status: 2 })];
    await say('帮我勾掉');
    expect(screen.queryByText('没改成')).toBeNull();
    expect(box().checked).toBe(true);
  });
});

describe('聊天草稿', () => {
  const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
  const type = (value: string) => fireEvent.change(input(), { target: { value } });

  it('跨过 900 像素时保留', async () => {
    wide = false;
    await show();
    type('写到一半');
    await resizeTo(true);
    expect(input().value).toBe('写到一半');
    await resizeTo(false);
    expect(input().value).toBe('写到一半');
  });

  it('窄屏切标签后保留', async () => {
    wide = false;
    await show();
    type('写到一半');
    await click(screen.getByRole('link', { name: '日历' }));
    expect(input().value).toBe('写到一半'); // 同一份草稿
    await click(screen.getByRole('link', { name: '聊天' }));
    expect(input().value).toBe('写到一半');
  });
});

describe('翻月选中同一个号数', () => {
  const heading = () => [...document.querySelectorAll('.side h2')].map((x) => x.textContent);
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 400)); });
  const flip = async (name: '上个月' | '下个月', times = 1) => {
    for (let i = 0; i < times; i++) await click(screen.getByRole('button', { name }));
    await settle();
  };
  const dayRequests = () => calls('GET', '/api/tasks?date=').map((c) => c[0].split('=')[1]);

  it('点了 31 号：2 月 28，3 月回到 31；往回翻、跨年', async () => {
    await show();
    await click(cell('31'));
    await flip('下个月', 2);
    expect(heading()).toEqual(['2027年2月', '2月28日']);
    await flip('下个月');
    expect(heading()).toEqual(['2027年3月', '3月31日']);
    await flip('上个月', 4);
    expect(heading()).toEqual(['2026年11月', '11月30日']);
    await flip('下个月');
    expect(heading()[1]).toBe('12月31日');
  });

  it('连着快翻到闰年 2 月：只取停下那一天；30 号', async () => {
    await show();
    await click(cell('30'));
    const before = dayRequests().length;
    await flip('下个月', 14);
    expect(heading()).toEqual(['2028年2月', '2月29日']);
    expect(dayRequests().slice(before)).toEqual(['2028-02-29']);
  });

  it('离开日历再回来还记得点的是 31 号；在缩到月底的那天上点一下就按新的算', async () => {
    wide = false;
    await show();
    await click(screen.getByRole('link', { name: '日历' }));
    await click(cell('31'));
    await flip('下个月', 2);
    await click(screen.getByRole('link', { name: '聊天' }));
    await click(screen.getByRole('link', { name: '日历' }));
    await flip('下个月');
    expect(heading()[1]).toBe('3月31日');
    await flip('上个月');
    await click(cell('28'));
    await flip('下个月');
    expect(heading()[1]).toBe('3月28日');
  });

  it('翻月还没停稳就点了某天：以点的为准', async () => {
    await show();
    await click(screen.getByRole('button', { name: '下个月' }));
    await click(cell('7'));
    await settle();
    expect(heading()).toEqual(['2027年1月', '1月7日']);
  });
});
