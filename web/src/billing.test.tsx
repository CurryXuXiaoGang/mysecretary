import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { setLang, t } from './i18n';
import { browserBack, MemoryRouter } from './testRouter';
import { cookie, gone, LOGIN, resetSession, signIn } from './testSession';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const PAY = 'https://openapi.alipay.com/gateway.do?method=alipay.trade.page.pay';
// 支付宝跳回来的地址：订单号、金额、签名都是它自己加上的
const BACK = '/billing?charset=utf-8&out_trade_no=ap1web&method=alipay.trade.page.pay.return&total_amount=10.00&trade_no=2026123022001&sign=abc%2Bdef';
const CREATE = 'POST /api/billing/alipay/web-orders', ASK = 'GET /api/billing/alipay/orders/ap1web', REFUND = 'POST /api/billing/orders/9/refund';
const QUOTA = 'GET /api/billing/quota', PACKAGES = 'GET /api/billing/packages', RECORDS = 'GET /api/billing/orders';
const packages = [
  { code: 'starter', name: '入门包', points: 100, priceCents: 100 }, { code: 'standard', name: '标准包', points: 1200, priceCents: 1000 },
  { code: 'premium', name: '高级包', points: 3000, priceCents: 2500 }, { code: 'professional', name: '专业包', points: 5000, priceCents: 4000 },
];
const at = '2026-12-30T21:40:00'; // 不带时区：按这台电脑的时间写，测试在哪个时区跑都一样
const record = (over: object = {}) => ({ orderId: '9', packageName: '标准包', amountCents: 1000, points: 1200, paidAt: at, status: 'paid', refundable: true, reason: null, ...over });
const order = (status: string) => () => json({ orderId: '9', status, points: 1200, amountCents: 1000, paidAt: status === 'pending' ? null : at });
const me = {
  id: 'u1', isTestAccount: false, nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
};

let balance: number;
let records: ReturnType<typeof record>[];
let answers: Record<string, () => Response | Promise<Response>>; // 哪个请求换一种回答
const calls: string[] = [];
const count = (call: string) => calls.filter((c) => c === call).length;
const offline = () => { throw new TypeError('Failed to fetch'); };
const silent = () => new Promise<Response>(() => {}); // 一直不回话

const Probe = () => { const { pathname, search } = useLocation(); return <output data-testid="path">{pathname + search}</output>; };
const path = () => screen.getByTestId('path').textContent;
const wait = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const open = async (...where: string[]) => {
  render(<MemoryRouter initialEntries={where} initialIndex={where.length - 1}><App /><Probe /></MemoryRouter>);
  await wait();
};
const reopen = async (...where: string[]) => { cleanup(); await open(...where); };
const click = async (el: Element) => { fireEvent.click(el); await wait(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole('link', { name });
const pay = () => document.querySelector<HTMLButtonElement>('.stepfoot .primary')!;
const page = () => document.querySelector('.page')!.textContent!;
const told = () => screen.getByRole('alert').textContent;
// 按后退从支付宝回来：浏览器把离开时的页面原样恢复
const restored = async () => {
  await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
  await wait();
};
const comeBack = async () => { await wait(16_000); fireEvent.pointerMove(window); await wait(); };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  setLang('zh', true);
  balance = 128;
  records = [record()];
  answers = {};
  calls.length = 0;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (url.startsWith(LOGIN)) return json({}, cookie.user ? 200 : 401);
    const call = `${init.method ?? 'GET'} ${new URL(url, 'http://x').pathname}`;
    calls.push(call);
    if (!cookie.user) return json({}, 401);
    if (answers[call]) return answers[call]();
    switch (call) {
      case 'GET /api/users/me': return json({ ...me, id: cookie.user });
      case QUOTA: return json({ balance, estimatedReplies: Math.floor(balance / 2) });
      case PACKAGES: return json(packages);
      case RECORDS: return json({ orders: records });
      case CREATE: return json({ orderId: '9', outTradeNo: 'ap1web', status: 'pending', amountCents: 1000, points: 1200, payUrl: PAY }, 201);
      case ASK: return order('pending')();
      case REFUND: return json({ status: 'refunded', amountCents: 1000, points: 1200 });
      case 'GET /api/tasks/7': return json({ id: '7', level: 4, title: '跑步', description: null, periodStart: '2026-12-30', periodEnd: '2026-12-30', status: 1, ancestors: [] });
      case 'GET /api/chat/messages': return json([{ id: 's1', role: 2, content: '早', createdAt: at }]);
      default: return json([]);
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('进入充值页', () => {
  it('Scenario 从横幅进来：点「设置」去设置页', async () => {
    balance = 0;
    await open('/');
    await click(link('点数不足，点击充值继续使用'));
    expect(path()).toBe('/billing');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('Scenario 从设置页进来：再返回，回到设置页', async () => {
    await open('/settings');
    await click(link(/128 点/));
    expect(path()).toBe('/billing');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('Scenario 没有登录：先去登录，回来的地址就是这一页，支付宝带来的订单号也在里面', async () => {
    cookie.user = null;
    window.history.replaceState(null, '', BACK);
    await open(BACK);
    expect(gone).toHaveLength(1);
    expect(new URL(gone[0]).searchParams.get('next')).toBe(window.location.origin + BACK);
    signIn();
    await reopen(BACK);
    expect(page()).toContain('正在确认支付结果…');
  });

  it('Scenario 付完回来点「设置」：去设置页，不回支付宝；直接打开的也是', async () => {
    await open('/settings', BACK);
    await click(button('返回'));
    expect(path()).toBe('/settings');
    await reopen('/billing');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });
});

describe('余额、套餐和说明', () => {
  it('Scenario 刚打开', async () => {
    await open('/billing');
    expect(page()).toContain('128 点');
    expect(page()).toContain('≈ 64 条 AI 回复');
    expect(button(/标准包/).getAttribute('aria-pressed')).toBe('true');
    expect(button(/标准包/).textContent).toContain('推荐');
    expect(button(/专业包/).textContent).toContain('最划算');
    expect(pay().textContent).toBe('支付宝支付  ¥10（1200 点）');
    for (const k of ['billingExplainPoint1', 'billingExplainPoint3', 'refundRule1', 'refundRule4'] as const) expect(page()).toContain(t(k));
  });

  it('Scenario 换一个套餐：只是选中，不下单', async () => {
    await open('/billing');
    await click(button(/专业包/));
    expect(screen.getAllByRole('button', { pressed: true })).toEqual([button(/专业包/)]);
    expect(pay().textContent).toBe('支付宝支付  ¥40（5000 点）');
    expect(count(CREATE)).toBe(0);
  });

  it.each([
    ['套餐', PACKAGES, '套餐加载失败，点击重试'], ['余额', QUOTA, '余额加载失败，点击重试'], ['充值记录', RECORDS, '充值记录加载失败，点击重试'],
  ])('Scenario %s没取到：只在那一处说明，点一下只重取它', async (_name, call, text) => {
    answers[call] = () => json({ message: '服务器开小差了' }, 500);
    await open('/billing');
    expect(pay().disabled).toBe(call === PACKAGES);
    expect(screen.getAllByRole('button', { name: /加载失败/ })).toHaveLength(1);
    delete answers[call];
    const before = calls.length;
    await click(button(text));
    expect(calls.slice(before)).toEqual([call]);
    expect(page()).not.toContain('加载失败');
    expect(pay().disabled).toBe(false);
  });

  it('Scenario 刚在手机上充过：回来动一下鼠标，余额和记录更新，选好的套餐不变', async () => {
    records = [];
    await open('/billing');
    await click(button(/高级包/));
    balance = 1328;
    records = [record()];
    await comeBack();
    expect(page()).toContain('1328 点');
    expect(button('申请退款')).toBeTruthy();
    expect(button(/高级包/).getAttribute('aria-pressed')).toBe('true');
    answers[QUOTA] = offline;
    await comeBack();
    expect(page()).toContain('1328 点'); // 这次没取到：旧的留着，那一处能重试
    expect(button('余额加载失败，点击重试')).toBeTruthy();
  });

  it('英文界面', async () => {
    setLang('en', true);
    await open('/billing');
    expect(pay().textContent).toBe('Pay with Alipay  ¥10 (1200 points)');
    expect(page()).toContain('128 points');
    expect(page()).toContain('Refund policy');
  });
});

describe('去支付宝付款', () => {
  it('Scenario 扫码付款：按选中的套餐下单，在这个标签页打开支付宝', async () => {
    await open('/billing');
    await click(pay());
    expect(JSON.parse(fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')![1].body)).toEqual({ packageCode: 'standard' });
    expect(gone).toEqual([PAY]);
    expect([pay().disabled, pay().textContent]).toEqual([true, '正在打开支付宝…']);
    expect(button(/专业包/).disabled).toBe(true);
    expect(button('申请退款').disabled).toBe(true);
  });

  it('Scenario 连点两下：只生成一笔订单', async () => {
    await open('/billing');
    fireEvent.click(pay());
    fireEvent.click(pay());
    await wait();
    expect(count(CREATE)).toBe(1);
  });

  it('Scenario 断网时点付款：说没连上，留在这一页；网好了再点能去付', async () => {
    await open('/billing');
    await click(button(/专业包/));
    answers[CREATE] = offline;
    await click(pay());
    expect(told()).toBe('网络连接失败，请检查网络后重试');
    expect([path(), pay().textContent]).toEqual(['/billing', '支付宝支付  ¥40（5000 点）']);
    delete answers[CREATE];
    await click(pay());
    expect(gone).toEqual([PAY]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Scenario 还没开通：写服务端给的说明，不离开，记录照旧', async () => {
    answers[CREATE] = () => json({ message: '网页充值还没开通，请先用安卓手机上的 App 充值', code: 'web_topup_unavailable' }, 503);
    await open('/billing');
    await click(pay());
    expect(told()).toBe('网页充值还没开通，请先用安卓手机上的 App 充值');
    expect(gone).toEqual([]);
    expect(pay().disabled).toBe(false);
    expect(document.querySelectorAll('.tag.paid')).toHaveLength(1);
  });

  it('支付宝一直没打开（断网、按了停止）：10 秒后说一声，能再点', async () => {
    await open('/billing');
    await click(pay());
    await wait(9_000);
    expect(pay().disabled).toBe(true);
    await wait(1_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
    expect(pay().disabled).toBe(false);
  });

  it.each([['没付', 'pending'], ['付了', 'paid']])('支付宝过了 10 秒才打开，%s就按后退回来：那句「没能打开」不留着', async (_name, status) => {
    await open('/billing');
    await click(pay());
    await wait(10_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
    answers[ASK] = order(status);
    await restored();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(page().includes('充值成功，已获得 1200 点')).toBe(status === 'paid');
  });

  it('登录在别的窗口换了人：点付款不下单', async () => {
    await open('/billing');
    signIn('u2');
    await click(pay());
    expect([count(CREATE), gone]).toEqual([0, []]);
  });

  // 第一次点付款，让下单一直不回话；返回值用来让它晚一点回话
  const hangCreate = () => {
    let answer!: (r: Response) => void;
    answers[CREATE] = () => new Promise((r) => { answer = r; });
    return () => answer(json({ orderId: '8', outTradeNo: 'ap1old', payUrl: `${PAY}&old=1` }, 201));
  };

  it('下单一直不回话：10 秒后说一声，能再点；再点照常付款，第一单晚到了也不理', async () => {
    const late = hangCreate();
    await open('/billing');
    await click(pay());
    await wait(9_000);
    expect(pay().disabled).toBe(true);
    await wait(1_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
    expect(pay().disabled).toBe(false);
    delete answers[CREATE];
    await click(pay());
    expect(gone).toEqual([PAY]);
    late();
    await wait();
    expect(gone).toEqual([PAY]);
    expect(sessionStorage.getItem('topup:u1')).toContain('ap1web');
    expect([pay().disabled, screen.queryByRole('alert')]).toEqual([true, null]);
  });

  it.each([
    ['成功', () => json({ outTradeNo: 'ap1old', payUrl: PAY }, 201)], ['失败', () => json({ message: '服务器开小差了' }, 500)],
  ])('超时以后下单才回%s：不带走人，不记单，提示不变', async (_name, response) => {
    let answer!: (r: Response) => void;
    answers[CREATE] = () => new Promise((r) => { answer = r; });
    await open('/billing');
    await click(pay());
    await wait(10_000);
    answer(response());
    await wait();
    expect([gone, sessionStorage.getItem('topup:u1')]).toEqual([[], null]);
    expect([told(), pay().disabled]).toEqual(['没能打开支付宝，请检查网络后重试', false]);
  });

  it('核对账号一直不回话：一样 10 秒后说一声；晚到了也不下单', async () => {
    await open('/billing');
    let answer!: (r: Response) => void;
    answers['GET /api/users/me'] = () => new Promise((r) => { answer = r; });
    await click(pay());
    await wait(10_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
    expect(pay().disabled).toBe(false);
    answer(json({ ...me, id: 'u1' }));
    await wait();
    expect([count(CREATE), gone]).toEqual([0, []]);
  });

  it('订单回来以后，等付款页打开的 10 秒重新算', async () => {
    const late = hangCreate();
    await open('/billing');
    await click(pay());
    await wait(8_000);
    late();
    await wait(8_000);
    expect(gone).toEqual([`${PAY}&old=1`]);
    expect([pay().disabled, screen.queryByRole('alert')]).toEqual([true, null]);
    await wait(2_000);
    expect(told()).toBe('没能打开支付宝，请检查网络后重试');
  });

  it('下单还没回来，页面被浏览器原样恢复了：回答不理，不带走人', async () => {
    const late = hangCreate();
    await open('/billing');
    await click(pay());
    await restored();
    late();
    await wait();
    expect([gone, sessionStorage.getItem('topup:u1')]).toEqual([[], null]);
    expect([pay().disabled, screen.queryByRole('alert')]).toEqual([false, null]);
  });

  it('第一单的付款页来得慢，又点了一次，这时第一单的付款页打开、付完按后退：写第一单充值成功，第二单晚到了不理', async () => {
    await open('/billing');
    await click(pay());
    await wait(10_000);
    const late = hangCreate();
    await click(pay());
    answers[ASK] = order('paid');
    await restored();
    expect(page()).toContain('充值成功，已获得 1200 点');
    const kept = sessionStorage.getItem('topup:u1');
    late();
    await wait();
    expect(gone).toEqual([PAY]);
    expect(sessionStorage.getItem('topup:u1')).toBe(kept);
    expect(page()).toContain('充值成功，已获得 1200 点');
    expect([pay().disabled, screen.queryByRole('alert')]).toEqual([false, null]);
  });

  it('下单没成：过了 10 秒，服务端给的说明还在', async () => {
    answers[CREATE] = () => json({ message: '网页充值还没开通，请先用安卓手机上的 App 充值', code: 'web_topup_unavailable' }, 503);
    await open('/billing');
    await click(pay());
    await wait(11_000);
    expect(told()).toBe('网页充值还没开通，请先用安卓手机上的 App 充值');
  });

  it('下单还没回来就去了别的页面：不再把人带去付款', async () => {
    let answer!: (r: Response) => void;
    answers[CREATE] = () => new Promise((r) => { answer = r; });
    await open('/billing');
    await click(pay());
    await click(button('返回'));
    answer(json({ outTradeNo: 'ap1web', payUrl: PAY }, 201));
    await wait();
    expect([path(), gone]).toEqual(['/settings', []]);
  });

  it('本地开发没有付款页：已经到账了，直接写充值成功', async () => {
    answers[CREATE] = () => json({ orderId: '9', outTradeNo: 'ap1web', status: 'paid', amountCents: 1000, points: 1200 }, 201);
    answers[ASK] = order('paid');
    await open('/billing');
    await click(pay());
    expect(page()).toContain('充值成功，已获得 1200 点');
    expect([gone, pay().disabled]).toEqual([[], false]);
  });
});

describe('回来以后确认到账', () => {
  it('Scenario 付完回来：先写正在确认，确认到了写成功，余额和记录跟着更新', async () => {
    records = [];
    await open(BACK);
    expect(path()).toBe('/billing');
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    balance = 1328;
    records = [record()];
    await wait(2_000);
    expect(page()).toContain('充值成功，已获得 1200 点¥10.00 · 12-30 21:40');
    expect(page()).toContain('1328 点');
    expect(document.querySelectorAll('.tag.paid')).toHaveLength(1);
    const asked = count(ASK);
    await wait(60_000);
    expect(count(ASK)).toBe(asked);
  });

  it('Scenario 支付宝说成功但服务端没确认：不写充值成功，余额不变，每 2 秒问一次', async () => {
    await open(BACK);
    await wait(10_000);
    expect(count(ASK)).toBe(6);
    expect(page()).toContain('正在确认支付结果…');
    expect(page()).not.toContain('充值成功');
    expect(page()).toContain('128 点');
  });

  it('Scenario 一分钟还没确认到：写会自动到账，改成 10 秒问一次；确认到了写已到账', async () => {
    await open(BACK);
    await wait(58_000);
    expect(page()).toContain('正在确认支付结果…');
    await wait(2_000);
    expect(page()).toContain('支付结果还在确认中。如果你已经付款，点数会在确认后自动到账');
    const asked = count(ASK);
    await wait(120_000);
    expect(count(ASK) - asked).toBe(12);
    answers[ASK] = order('paid');
    await wait(10_000);
    expect(page()).toContain('点数已到账，已获得 1200 点');
  });

  it('一共问 11 分钟，还没有就不问了，说明留着', async () => {
    await open(BACK);
    await wait(665_000);
    const asked = count(ASK);
    await wait(60_000);
    expect(count(ASK)).toBe(asked);
    expect(page()).toContain('支付结果还在确认中');
  });

  it('中间没连上：接着问', async () => {
    answers[ASK] = offline;
    await open(BACK);
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功');
  });

  it('Scenario 刷新：看到成功以后再打开，是普通的充值页；还在确认时刷新，接着确认', async () => {
    await open(BACK);
    await reopen('/billing');
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功');
    await reopen('/billing');
    expect(page()).not.toContain('充值成功');
  });

  it('Scenario 回来时登录过期了：去登录，登录后接着确认这一笔', async () => {
    await open(BACK);
    cookie.user = null;
    await wait(2_000);
    expect(gone).toHaveLength(1);
    signIn();
    answers[ASK] = order('paid');
    await reopen('/billing');
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('查询一直不回话：满 1 分钟照样写会自动到账，接着问；放弃掉的那一问晚到了也不算', async () => {
    let late!: (r: Response) => void;
    answers[ASK] = () => { answers[ASK] = silent; return new Promise((r) => { late = r; }); };
    await open(BACK);
    await wait(59_000);
    expect(page()).toContain('正在确认支付结果…');
    await wait(1_000);
    expect(page()).toContain('支付结果还在确认中');
    expect(count(ASK)).toBeGreaterThan(1);
    late(order('paid')());
    await wait();
    expect(page()).not.toContain('已获得');
    answers[ASK] = order('paid');
    await wait(22_000);
    expect(page()).toContain('点数已到账，已获得 1200 点');
  });

  it('有一问没回话：过一会儿再问，问到了就写成功', async () => {
    answers[ASK] = () => { answers[ASK] = order('paid'); return silent(); };
    await open(BACK);
    await wait(12_000);
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('过了 11 分钟不再定时问：人每回来一次问一次，到账了就写', async () => {
    await open(BACK);
    await wait(665_000);
    const asked = count(ASK);
    await comeBack();
    expect(count(ASK)).toBe(asked + 1);
    answers[ASK] = order('paid');
    await comeBack();
    expect(count(ASK)).toBe(asked + 2);
    expect(page()).toContain('点数已到账，已获得 1200 点');
  });

  it('原样恢复的页面上，旧的那一轮先问到了到账：随后核对完账号，「充值成功」还在', async () => {
    await open(BACK);
    let answer!: (r: Response) => void;
    answers['GET /api/users/me'] = () => new Promise((r) => { answer = r; });
    await restored();
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功，已获得 1200 点');
    answer(json({ ...me, id: 'u1' }));
    await wait();
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('还在确认时又去付一单：上一单的提示收起来，不再问', async () => {
    await open(BACK);
    await click(pay());
    expect(page()).not.toContain('正在确认');
    const asked = count(ASK);
    await wait(8_000);
    expect(count(ASK)).toBe(asked);
  });

  it('前一单还在确认时又点付款，下单没成：前一单接着确认', async () => {
    await open(BACK);
    answers[CREATE] = () => json({ message: '服务器开小差了' }, 500);
    await click(pay());
    expect(told()).toBe('服务器开小差了');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功，已获得 1200 点');
  });
});

describe('没付就回来', () => {
  const leave = async () => { await open('/billing'); await click(pay()); };

  it('Scenario 不想付了：按钮能再点，自己问一次，不写正在确认，也不说没能打开', async () => {
    await leave();
    await restored();
    await wait(30_000);
    expect(pay().disabled).toBe(false);
    expect(page()).not.toContain('正在确认');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(count(ASK)).toBe(1);
  });

  it('Scenario 付了款但按的是后退：写充值成功', async () => {
    await leave();
    answers[ASK] = order('paid');
    await restored();
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('浏览器重新打开这一页的，也问一次', async () => {
    await leave();
    answers[ASK] = order('paid');
    await reopen('/billing');
    expect(page()).toContain('充值成功');
  });

  it('按后退回来，登录已经换了人：不问上一个人的那一单', async () => {
    await leave();
    signIn('u2');
    await restored();
    await wait(5_000);
    expect(count(ASK)).toBe(0);
  });

  it('按后退回来问的那一次没连上：接着问，网好了写充值成功；中间不写正在确认', async () => {
    await leave();
    answers[ASK] = offline;
    await restored();
    await wait(70_000);
    expect(page()).not.toContain('确认');
    answers[ASK] = order('paid');
    await wait(10_000);
    expect(page()).toContain('充值成功，已获得 1200 点');
  });

  it('过了 11 分钟还没问到过：回来问到「待付」就够了，再回来不问', async () => {
    await leave();
    answers[ASK] = offline;
    await restored();
    await wait(665_000);
    answers[ASK] = order('pending');
    const asked = count(ASK);
    await comeBack();
    expect(count(ASK)).toBe(asked + 1);
    await comeBack();
    expect(count(ASK)).toBe(asked + 1);
  });

  it('在别的标签页里退出登录了：去付过的那一单不留着', async () => {
    await leave();
    expect(sessionStorage.getItem('topup:u1')).not.toBeNull();
    cookie.user = null;
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'signedOut', newValue: String(Date.now()) })); });
    await wait();
    expect(sessionStorage.getItem('topup:u1')).toBeNull();
  });

  it.each([['别人的或不存在的', () => json({ message: '订单不存在' }, 404)], ['关掉的', order('closed')], ['退款中的', order('refunding')], ['退过款的', order('refunded')]])(
    'Scenario 别人的订单号：%s，都是普通的充值页，不再问', async (_name, answer) => {
      answers[ASK] = answer;
      await open(BACK);
      expect(document.querySelector('[role=status]')!.textContent).toBe('');
      expect(page()).not.toContain('订单不存在');
      await reopen('/billing');
      expect(count(ASK)).toBe(1);
    });

  it('换了账号，或者退出登录又登录：不问上一个人的那一单', async () => {
    await leave();
    signIn('u2');
    await reopen('/billing');
    expect(count(ASK)).toBe(0);
    signIn();
    await reopen('/settings');
    await click(button(/退出登录/));
    await click(button('退出'));
    signIn();
    await reopen('/billing');
    expect(count(ASK)).toBe(0);
  });
});

describe('充值记录和申请退款', () => {
  const ask = async () => { await click(button('申请退款')); return within(screen.getByRole('dialog')); };

  it('每条写套餐、金额、点数、状态、时间；不能退的写原因', async () => {
    records = [
      record(), record({ orderId: '8', refundable: false, reason: 'used' }), record({ orderId: '7', refundable: false, reason: 'expired' }),
      record({ orderId: '6', refundable: false, reason: '新的原因' }), record({ orderId: '5', status: 'refunding', refundable: false, reason: 'refunding' }), record({ orderId: '4', status: 'refunded', refundable: false, reason: 'refunded' }),
    ];
    await open('/billing');
    const cards = [...document.querySelectorAll('.card')].map((c) => c.textContent!).filter((x) => x.startsWith('标准包'));
    const same = '¥10.00 · 1200 点12-30 21:40';
    expect(cards).toEqual([
      `标准包已付款${same}申请退款`, `标准包已付款${same}点数已被使用，不能退款`, `标准包已付款${same}已超过两个月，不能退款`,
      `标准包已付款${same}暂时不能退款`, `标准包退款中${same}`, `标准包已退款${same}`,
    ]);
  });

  it('Scenario 在网页上退手机上充的：确认框写清楚，确认后才退，退完重取', async () => {
    await open('/billing');
    const dialog = await ask();
    expect(screen.getByRole('dialog').textContent).toContain('退款 ¥10.00，款项退回你的原支付宝账户。将扣回这笔订单的 1200 点，退款后不能恢复。');
    expect(screen.getByRole('dialog').textContent).toContain(t('refundRule2'));
    expect(count(REFUND)).toBe(0);
    balance = 0;
    records = [record({ status: 'refunded', refundable: false, reason: 'refunded' })];
    await click(dialog.getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('退款成功：¥10.00 将退回你的支付宝账户');
    expect(count(REFUND)).toBe(1);
    expect(page()).toContain('当前余额0 点');
    expect(document.querySelectorAll('.tag.refunded')).toHaveLength(1);
  });

  it('Scenario 在确认框里改主意：不退', async () => {
    await open('/billing');
    await click((await ask()).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(count(REFUND)).toBe(0);
  });

  it('Scenario 支付宝没同意退：写原因，重取，还能再申请', async () => {
    answers[REFUND] = () => json({ message: '暂时无法退款，请稍后再试' }, 503);
    await open('/billing');
    const before = count(RECORDS);
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('暂时无法退款，请稍后再试');
    expect(count(RECORDS)).toBe(before + 1);
    expect(button('申请退款').disabled).toBe(false);
  });

  it('Scenario 退款结果还不确定：写正在处理', async () => {
    answers[REFUND] = () => json({ status: 'refunding', amountCents: 1000, points: 1200 });
    await open('/billing');
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(told()).toBe('退款正在处理，到账后会更新记录');
  });

  it('退款没回来以前，不能付款，也不能退别的', async () => {
    records = [record(), record({ orderId: '8' })];
    let answer!: (r: Response) => void;
    answers[REFUND] = () => new Promise((r) => { answer = r; });
    await open('/billing');
    await click(screen.getAllByRole('button', { name: '申请退款' })[0]);
    await click(button('确认退款'));
    const buttons = () => [pay(), ...screen.getAllByRole('button', { name: '申请退款' })].map((b) => (b as HTMLButtonElement).disabled);
    expect(buttons()).toEqual([true, true, true]);
    answer(json({ status: 'refunded', amountCents: 1000, points: 1200 }));
    await wait();
    expect(buttons()).toEqual([false, false, false]);
  });

  it('刚充好就退款：只留退款的结果', async () => {
    answers[ASK] = order('paid');
    await open(BACK);
    expect(page()).toContain('充值成功');
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(page()).not.toContain('充值成功');
    expect(told()).toBe('退款成功：¥10.00 将退回你的支付宝账户');
  });

  it('还在确认时退另一单：接着确认', async () => {
    await open(BACK);
    await click((await ask()).getByRole('button', { name: '确认退款' }));
    expect(page()).toContain('正在确认支付结果…');
    answers[ASK] = order('paid');
    await wait(2_000);
    expect(page()).toContain('充值成功');
  });

  it('登录在别的窗口换了人：确认退款也不退', async () => {
    await open('/billing');
    const dialog = await ask();
    signIn('u2');
    await click(dialog.getByRole('button', { name: '确认退款' }));
    expect(count(REFUND)).toBe(0);
  });

  it('Scenario 还没充过', async () => {
    records = [];
    await open('/billing');
    expect(page()).toContain('还没有充值记录');
  });
});

describe('充好以后，聊天的横幅', () => {
  it.each([['主页', '/'], ['任务详情', '/task/7']])('Scenario 从横幅去充值：浏览器后退回到%s，横幅没了，能直接输入', async (_name, where) => {
    balance = 0;
    await open(where);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
    await click(link('点数不足，点击充值继续使用'));
    await click(pay());
    answers[ASK] = order('paid');
    balance = 1200;
    await restored();
    await browserBack(); await wait();
    expect(path()).toBe(where);
    expect(screen.queryByRole('link', { name: /点数不足/ })).toBeNull();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(false);
  });
});
