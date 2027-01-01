import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, browser, sameUser } from '../api';
import { keepOrder } from '../billing/lastOrder';
import { useTopup } from '../billing/useTopup';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { Dialog } from '../Dialog';
import { Key, t } from '../i18n';
import { useMounted } from '../useMounted';
import { PageHeader } from './PageHeader';

// 价格、点数、能不能退，都以服务端为准
type Package = { code: string; name: string; points: number; priceCents: number };
type Past = {
  orderId: string; packageName: string; amountCents: number; points: number; paidAt: string | null;
  status: 'paid' | 'refunding' | 'refunded'; refundable: boolean; reason: string | null;
};
const labels: Record<string, [Key, string]> = { standard: ['billingLabelRecommended', 'tag'], professional: ['billingLabelBestValue', 'tag value'] };
const statuses: Record<Past['status'], Key> = { paid: 'billingStatusPaid', refunding: 'billingStatusRefunding', refunded: 'billingStatusRefunded' };
const blocks: Record<string, Key> = { used: 'billingBlockUsed', expired: 'billingRefundExpired', unsupported_channel: 'billingBlockUnsupportedChannel' };
const points: Key[] = ['billingExplainPoint1', 'billingExplainPoint2', 'billingExplainPoint3'];
const rules: Key[] = ['refundRule1', 'refundRule2', 'refundRule3', 'refundRule4']; // 和用户协议第五条（五）一致
const yuan = (cents: number) => (cents / 100).toFixed(2);
const pad = (n: number) => String(n).padStart(2, '0');
function when(at: string | null) {
  if (!at) return '';
  const d = new Date(at);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const Lines = ({ of }: { of: Key[] }) => <ul className="rules">{of.map((k) => <li key={k}>{t(k)}</li>)}</ul>;

export function Billing({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { key, state } = useLocation();
  // 直接打开的、从支付宝回来的，没有可以回去的上一页
  const direct = key === 'default' || state?.direct === true;
  const quota = useLoad<{ balance: number; estimatedReplies: number }>('/billing/quota');
  const packages = useLoad<Package[]>('/billing/packages');
  const records = useLoad<{ orders: Past[] }>('/billing/orders');
  const { replies, loadQuota } = useChat();
  const reload = () => Promise.all([quota.reload(), records.reload(), loadQuota()]); // 最后一个：聊天那边「点数不足」的横幅也跟着变
  useComeback(reload);
  useChanged(replies, reload); // 主页那句回完了，点数才扣
  const { topup, clear, again } = useTopup(userId, () => void reload());

  const [picked, setPicked] = useState('standard');
  const list = packages.data ?? [];
  const chosen = list.find((p) => p.code === picked) ?? list[0];
  const [busy, setBusy] = useState<'pay' | 'refund' | null>(null); // 付款和退款，同一时间只做一件
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined); // 正在下单或去支付宝，多久没有下文就算没打开
  const mounted = useMounted();
  const attempt = useRef(0); // 点付款的序号：超时、页面被原样恢复也往前走一格，之前那一次的回答就作废
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);
  const [asking, setAsking] = useState<Past | null>(null);

  // 按后退从支付宝回来，浏览器会原样恢复离开时的样子：按钮要能再点
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      attempt.current++; // 走之前还没回来的下单，回来后不能再把人带走
      clearTimeout(leaving.current);
      setBusy(null);
      setMessage(null); // 走之前说过「没能打开」的，回来时已经不对了
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  });

  useEffect(() => () => clearTimeout(leaving.current), []);

  const pay = async () => {
    setBusy('pay');
    setMessage(null);
    const mine = ++attempt.current;
    const stale = () => mine !== attempt.current; // 作废了的：回答和出错一概不理，页面上的东西也不动
    // 下单等 10 秒，订单回来后等付款页打开再等 10 秒。请求本身没有时限，断网时不能让按钮一直灰着
    const wait = () => {
      clearTimeout(leaving.current);
      leaving.current = setTimeout(() => {
        attempt.current++;
        setBusy(null);
        setMessage({ text: t('billingOpenFailed'), failed: true });
      }, 10_000);
    };
    wait();
    try {
      if (!(await sameUser(userId)) || stale()) return; // 换了人的，整页正在换掉
      const order = await api<{ outTradeNo: string; payUrl?: string }>('/billing/alipay/web-orders', 'POST', { packageCode: chosen.code });
      // 作废了的、人已经去了别的页面的：不把他带走。没人付的订单在服务端自己过期
      if (stale() || !mounted.current) return;
      clear(); // 单下成了才收起上一单的：没下成的话，上一单还要接着确认
      keepOrder(userId, { no: order.outTradeNo, returned: false });
      if (order.payUrl) {
        wait(); // 没走成的（断网、按了停止），人还在这一页：说一声，能再点
        return browser.go(order.payUrl);
      }
      again(); // 本地开发没有付款页，已经到账了
    } catch (e) {
      if (stale()) return;
      setMessage({ text: (e as ApiError).message, failed: true });
    }
    clearTimeout(leaving.current);
    setBusy(null);
  };

  const refund = async (x: Past) => {
    setAsking(null);
    setBusy('refund');
    setMessage(null);
    try {
      if (!(await sameUser(userId))) return; // 整页正在换掉
      if (topup?.is === 'paid') clear(); // 「充值成功」不和退款结果摆在一起
      const done = await api<{ status: string; amountCents: number }>(`/billing/orders/${x.orderId}/refund`, 'POST');
      setMessage({ text: done.status === 'refunded' ? t('billingRefundDone', { amount: yuan(done.amountCents) }) : t('billingRefundPending') });
    } catch (e) {
      setMessage({ text: (e as ApiError).message, failed: true });
    }
    await reload(); // 没退成也重取：可能是这一笔的点数刚被用掉
    setBusy(null);
  };

  // 哪一样没取到，就在它那一处说明，点一下只重取它；取到过的旧内容留着
  const part = (load: { data?: unknown; error?: string; reload: () => unknown }, failed: Key) =>
    load.error ? <button className="error" onClick={() => void load.reload()}>{t(failed)}</button> : load.data === undefined && <p className="weak">{t('loading')}</p>;

  return (
    <div className="page builderpage">
      <PageHeader title={t('billingPageTitle')} parent="settingsTitle" onBack={direct ? () => navigate('/', { replace: true }) : undefined} />
      <div className="topup grow">
        <div role="status">
          {topup && (
            <div className={topup.is === 'slow' ? 'card later' : 'card'}>
              {topup.is === 'paid' ? (
                <>
                  <div className="ok">{t(topup.late ? 'billingAdded' : 'billingTopUpSuccess', { points: topup.order.points })}</div>
                  <div className="weak">¥{yuan(topup.order.amountCents)} · {when(topup.order.paidAt)}</div>
                </>
              ) : t(topup.is === 'slow' ? 'billingPaymentPending' : 'billingConfirmingPayment')}
            </div>
          )}
        </div>
        <div className="card wallet">
          <div className="weak">{t('billingCurrentBalance')}</div>
          {quota.data && (
            <>
              <div className="big">{t('billingBalance', { balance: quota.data.balance })}</div>
              <div className="weak">{t('billingEstimatedReplies', { count: quota.data.estimatedReplies })}</div>
            </>
          )}
          {part(quota, 'billingBalanceFailedRetry')}
        </div>
        <div className="card row">
          <b className="alipay" aria-hidden>{t('billingAlipayIcon')}</b>
          <span className="grow">{t('billingPaymentMethod')}</span>
          <i aria-hidden>✓</i>
        </div>

        <h3>{t('billingSelectPackage')}</h3>
        {part(packages, 'billingPackagesFailedRetry')}
        <div className="packages">
          {list.map((p) => (
            <button key={p.code} aria-pressed={p === chosen} disabled={busy === 'pay'} onClick={() => setPicked(p.code)}>
              <span className="row between"><b>{p.name}</b>{labels[p.code] && <span className={labels[p.code][1]}>{t(labels[p.code][0])}</span>}</span>
              <span className="points">{t('billingPackagePoints', { points: p.points })}</span>
              <span className="weak">¥{p.priceCents / 100}</span>
            </button>
          ))}
        </div>

        <h3>{t('billingRecordsTitle')}</h3>
        <p className="weak">{t('billingRecordsSubtitle')}</p>
        {part(records, 'billingRecordsFailedRetry')}
        {records.data?.orders.length === 0 && <p className="weak">{t('billingRecordsEmpty')}</p>}
        {records.data?.orders.map((x) => (
          <div className="card" key={x.orderId}>
            <div className="row between"><b>{x.packageName}</b><span className={`tag ${x.status}`}>{t(statuses[x.status])}</span></div>
            <div className="small">{t('billingRecordLine', { amount: yuan(x.amountCents), points: x.points })}</div>
            <div className="weak">{when(x.paidAt)}</div>
            {x.status === 'paid' && (x.refundable
              ? <button className="refund" disabled={busy !== null} onClick={() => setAsking(x)}>{t('billingApplyRefund')}</button>
              : <div className="weak">{t(blocks[x.reason ?? ''] ?? 'billingBlockDefault')}</div>)}
          </div>
        ))}

        <div className="card explain">
          <b>{t('billingExplanationTitle')}</b>
          <Lines of={points} />
          <b>{t('billingRefundRulesTitle')}</b>
          <Lines of={rules} />
        </div>
      </div>
      <div className="stepfoot">
        {message && <p className={message.failed ? 'error' : undefined} role="alert">{message.text}</p>}
        <button className="primary pay" disabled={!chosen || busy !== null} onClick={() => void pay()}>
          {busy === 'pay' ? t('billingOpening') : chosen ? t('billingPayButtonWithPackage', { price: chosen.priceCents / 100, points: chosen.points }) : t('billingPayButton')}
        </button>
      </div>
      {asking && (
        <Dialog title={t('billingApplyRefund')} onClose={() => setAsking(null)}>
          <p>{t('billingRefundConfirmAmount', { amount: yuan(asking.amountCents) })}</p>
          <p>{t('billingRefundConfirmDeduct', { points: asking.points })}</p>
          <div className="weak">{t('billingRefundRulesTitle')}<Lines of={rules} /></div>
          <div className="actions">
            <button onClick={() => setAsking(null)} autoFocus>{t('cancel')}</button>
            <button className="error" onClick={() => void refund(asking)}>{t('billingConfirmRefund')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
