// 付完款回来，这一单到没到账：只听服务端的，支付宝带回来的「成功」不看
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { dropOrder, keepOrder, keptOrder, LastOrder } from './lastOrder';

export type Order = { status: 'pending' | 'paid' | 'closed' | 'refunding' | 'refunded'; points: number; amountCents: number; paidAt: string | null };
// late：已经写过「还在确认中」，后来才确认到的
export type Topup = { is: 'confirming' | 'slow' } | { is: 'paid'; order: Order; late: boolean };

// 先每 2 秒问一次，满 1 分钟改成 10 秒一次，再问 10 分钟；还没有结果就不问了，到账不受影响
const FAST = 2_000, PATIENCE = 60_000, SLOW = 10_000, GIVE_UP = PATIENCE + 600_000;

export function useTopup(userId: string, onPaid: () => void) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const back = new URLSearchParams(search).get('out_trade_no'); // 支付宝跳回来时带的订单号
  // null 是没有要问的。每次都是新的一份，换了就重新问
  const [asking, setAsking] = useState<LastOrder | null>(() => (back ? { no: back, returned: true } : keptOrder(userId)));
  const [topup, setTopup] = useState<Topup | null>(() => (asking?.returned ? { is: 'confirming' } : null));
  const paid = useRef(onPaid);
  useEffect(() => { paid.current = onPaid; });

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
    let left = false;
    let timer: ReturnType<typeof setTimeout>;
    // 有结果了，这一单不用再问
    const settle = (next: Topup | null) => { dropOrder(userId, no); setTopup(next); };
    const ask = async () => {
      // 404 是别人的订单号，或者没有这一单；别的错当作还没问到
      const order = await api<Order>(`/billing/alipay/orders/${encodeURIComponent(no)}`).catch((e: ApiError) => (e.status === 404 ? null : undefined));
      if (left) return;
      if (order?.status === 'paid') {
        settle({ is: 'paid', order, late: slow });
        return paid.current();
      }
      if (order === null || (order && order.status !== 'pending')) return settle(null); // 关掉的、退过款的也当没这回事
      if (!returned) return; // 没付就回来的，问一次就够
      const spent = Date.now() - began;
      slow = spent >= PATIENCE;
      if (slow) setTopup({ is: 'slow' });
      if (spent < GIVE_UP) timer = setTimeout(() => void ask(), slow ? SLOW : FAST);
    };
    void ask();
    return () => { left = true; clearTimeout(timer); };
  }, [asking, userId]);

  return {
    topup,
    // 又去付了一单：上一单的提示收起来，不再问
    clear: () => { setAsking(null); setTopup(null); },
    // 按后退回来，浏览器原样恢复了这一页：再看看刚才去付的那一单
    again: () => {
      const kept = keptOrder(userId);
      setAsking(kept);
      setTopup(kept?.returned ? { is: 'confirming' } : null);
    },
  };
}
