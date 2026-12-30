// 付完款回来，这一单到没到账：只听服务端的，支付宝带回来的「成功」不看
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useComeback } from '../comeback';
import { dropOrder, keepOrder, keptOrder, LastOrder } from './lastOrder';

export type Order = { status: 'pending' | 'paid' | 'closed' | 'refunding' | 'refunded'; points: number; amountCents: number; paidAt: string | null };
// late：已经写过「还在确认中」，后来才确认到的
export type Topup = { is: 'confirming' | 'slow' } | { is: 'paid'; order: Order; late: boolean };

// 先每 2 秒问一次，满 1 分钟改成 10 秒一次，再问 10 分钟；还没有结果就不问了，到账不受影响
const FAST = 2_000, PATIENCE = 60_000, SLOW = 10_000, GIVE_UP = PATIENCE + 600_000;
// 一问这么久没回话就当没问到：请求本身没有时限，不能让它卡住后面的
const NO_ANSWER = 10_000;

export function useTopup(userId: string, onPaid: () => void) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const back = new URLSearchParams(search).get('out_trade_no'); // 支付宝跳回来时带的订单号
  // null 是没有要问的。每次都是新的一份，换了就重新问
  const [asking, setAsking] = useState<LastOrder | null>(() => (back ? { no: back, returned: true } : keptOrder(userId)));
  const [topup, setTopup] = useState<Topup | null>(() => (asking?.returned ? { is: 'confirming' } : null));
  const paid = useRef(onPaid);
  useEffect(() => { paid.current = onPaid; });
  const once = useRef(() => {}); // 定时的问完了以后，再问一次
  const restored = useRef(false); // 页面是按后退原样恢复的，留着的那一单还没重新看过

  // 订单号记下来，地址变回 /billing：刷新不会再来一遍，支付宝带来的金额和签名也不留在地址栏里
  useEffect(() => {
    if (!back) return;
    keepOrder(userId, { no: back, returned: true });
    navigate('/billing', { replace: true, state: { direct: true } }); // 上一页是支付宝，页头的返回要去主页
  }, [back, userId, navigate]);

  useEffect(() => {
    if (!asking) return;
    const { no, returned } = asking;
    const began = Date.now();
    let slow = false;
    let over = false; // 过了总时限，不再定时问
    let done = false; // 有结果了，或者不归这一轮问了
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (run: () => void, ms: number) => {
      const timer = setTimeout(run, ms);
      timers.add(timer);
      return timer;
    };
    const stop = () => { done = true; timers.forEach(clearTimeout); };
    // 有结果了，这一单不用再问
    // 原样恢复的记号也在这里清掉：这一单已经有了结果，晚一步的「回来」再去找留着的那一单，会把刚写的提示抹掉
    const settle = (next: Topup | null) => { stop(); restored.current = false; dropOrder(userId, no); setTopup(next); };
    // null：404，别人的订单号，或者没有这一单；undefined：出错或没回话，当作还没问到
    const query = () => new Promise<Order | null | undefined>((answer) => {
      const timer = later(() => answer(undefined), NO_ANSWER); // 放弃以后晚到的回答不算
      void api<Order>(`/billing/alipay/orders/${encodeURIComponent(no)}`)
        .then(answer, (e: ApiError) => answer(e.status === 404 ? null : undefined))
        .finally(() => clearTimeout(timer));
    });
    const ask = async () => {
      const order = await query();
      if (done) return;
      if (order?.status === 'paid') {
        settle({ is: 'paid', order, late: slow });
        return paid.current();
      }
      if (order === null || (order && order.status !== 'pending')) return settle(null); // 关掉的、退过款的也当没这回事
      if (order && !returned) return stop(); // 没付就回来的，问到一次就够：过了总时限的，回来也不再问
      if (over) return;
      const spent = Date.now() - began;
      over = spent >= GIVE_UP;
      if (!over) later(() => void ask(), spent >= PATIENCE ? SLOW : FAST);
    };
    // 单独计时：正卡着一问也照样按时说
    if (returned) later(() => { slow = true; setTopup({ is: 'slow' }); }, PATIENCE);
    once.current = () => { if (over && !done) void ask(); };
    void ask();
    return () => { once.current = () => {}; stop(); };
  }, [asking, userId]);

  // 按后退回来，浏览器原样恢复了这一页：再看看刚才去付的那一单
  const again = () => {
    const kept = keptOrder(userId);
    setAsking(kept);
    setTopup(kept?.returned ? { is: 'confirming' } : null);
  };
  // 恢复的时候登录可能已经换了人：只做个记号，等 App 确认还是同一个账号再问
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) restored.current = true; };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  useComeback(() => {
    if (!restored.current) return once.current();
    restored.current = false;
    again();
  });

  return {
    topup,
    // 又去付了一单：上一单的提示收起来，不再问
    clear: () => { setAsking(null); setTopup(null); },
    again,
  };
}
