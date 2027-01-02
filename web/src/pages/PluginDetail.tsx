import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, sameUser } from '../api';
import { useLoad } from '../calendar/useLoad';
import { withLine } from '../chat/draft';
import { useChat } from '../chat/store';
import { useComeback } from '../comeback';
import { Confirm } from '../Confirm';
import { Key, t } from '../i18n';
import { KeyConnect } from '../plugins/KeyConnect';
import { leave } from '../plugins/leave';
import { AuthorSection } from '../plugins/AuthorSection';
import { PluginIcon, PluginStatus, PluginTags } from '../plugins/PluginIcon';
import { ReportButton } from '../plugins/ReportButton';
import { MineMarketStatus, PluginDetail as Info } from '../plugins/types';
import { isUrl } from '../plugins/url';
import { RingsHere } from '../reminders/RemindHere';
import { useAction } from '../plugins/useAction';
import { useConnectResult } from '../plugins/useConnectResult';
import { PageHeader, useUp } from './PageHeader';

// 授权没成功的原因。成功（ok）不在这里：连没连上只看服务端给的状态
const refusals = new Map<string | null, Key>([
  ['denied', 'connectDenied'], ['unavailable', 'connectUnavailable'], ['setupFailed', 'connectSetupFailed'], ['linkExpired', 'connectExpired'],
]);

function Detail({ id, userId }: { id: string; userId: string }) {
  const path = `/plugins/${encodeURIComponent(id)}`;
  const { data, error, status, reload } = useLoad<Info>(path);
  const builder = useLoad<{ canCreate: boolean; market?: boolean }>('/plugins/builder');
  const canCreate = builder.data?.canCreate; // 没取到就没有「编辑」，不提示
  const hasMarket = builder.data?.market;
  // 作者的市场状态：只在自己的插件且市场功能开启时取
  const mineMarketPath = data?.mine && !data.unavailable && hasMarket ? `/plugins/market/mine/${encodeURIComponent(id)}` : null;
  const { data: mineMarket, reload: reloadMineMarket } = useLoad<MineMarketStatus>(mineMarketPath);
  const [reportDone, setReportDone] = useState(false); // 「反映问题」成功后显示「已收到」
  useEffect(() => {
    if (!reportDone) return;
    const timer = setTimeout(() => setReportDone(false), 3000);
    return () => clearTimeout(timer);
  }, [reportDone]);
  const { busy, error: failure, run, reset, mine } = useAction();
  useComeback(() => {
    if (canCreate === undefined) void builder.reload();
    if (!busy) void reload(); // 正在装卸的，做完自己会重取
  });
  const [connect, setConnect] = useConnectResult();
  const [asking, setAsking] = useState<'uninstall' | 'disconnect' | 'remove' | null>(null);
  const [outdated, setOutdated] = useState<Info>(); // 断开或卸载已经成功、还没重取到新的那份
  const leaving = useRef(false); // 第三方的页面可能还在加载
  const navigate = useNavigate();
  const { state } = useLocation(); // 列表是从哪个入口进来的，带回去
  // 接口下的 builder、daily-cards 这些固定地址返回的不是插件
  const missing = status === 404 || (data !== undefined && data.id !== id);
  const plugin = missing ? undefined : data;
  const note = plugin?.reminder ? t('pluginStopsLater') : undefined; // 手机要等下次打开 App 才知道插件没了
  const service = plugin?.serviceName ?? '';
  const refusal = plugin?.needsAccount ? refusals.get(connect) : undefined;
  const off = plugin?.unavailable; // 移出名单了：只剩断开、卸载、删除
  const toConnect = !off && plugin?.needsAccount && plugin.connection !== 'connected';
  const keyGuide = toConnect ? plugin?.keyGuide : null; // 有它的在本页填密钥，不跳去授权
  const planStart = plugin?.installed ? plugin.planStart : null;
  const { draft: [draft, setDraft] } = useChat();
  const statusKnown = !(error && plugin === outdated); // 重取也失败时，上面的连接状态是旧的，不能再写

  // 在第三方的页面按后退回来时，浏览器可能原样恢复这一页：按钮还停在不可用，连接状态也可能变了
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted || !mine()) return; // 换了账户的，App 会把这一页换掉；退出了的，重取时去登录页
      leaving.current = false;
      reset();
      void reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [mine, reset, reload]);

  // 做下一件事时，之前说的原因（包括授权没成功的）就过时了
  const act: typeof run = (job, onFailure) => {
    setConnect(null);
    return run(job, onFailure);
  };
  // 失败也重取：可能已经在手机上装过、卸载过，或者整个删掉了
  const change = (method: 'POST' | 'DELETE', what: string) => act(async (live) => {
    await api(`${path}/${what}`, method);
    if (!live()) return;
    if (method === 'DELETE') setOutdated(plugin); // 断开和卸载都会删掉连接
    // 用不了又不是自己建的：卸掉以后什么都不剩，这一页再取就是「插件不存在」
    if (what === 'installation' && off && !plugin.mine) return navigate('/plugins', { replace: true, state });
    await reload();
  }, reload);
  const authorize = () => act(async (live) => {
    if (!plugin?.installed) await api(`${path}/installation`, 'POST');
    if (!live()) return;
    const { authorizeUrl } = await api<{ authorizeUrl: string }>(`${path}/connection/start`, 'POST', { client: 'web' });
    if (!live()) return;
    if (!isUrl(authorizeUrl, 'https:')) throw new Error(t('linkOpenFailed'));
    leaving.current = true;
    const result = await leave(authorizeUrl); // 走成了就等不到
    if (result === 'stopped' && live()) leaving.current = false; // 只是等久了的话，对方可能还在加载
  }, reload);
  const connectWithKey = (key: string, saved: () => void) => act(async (live) => {
    if (!(await sameUser(userId)) || !live()) return true; // 别的窗口换了账号：密钥不能存进那个账户，整页正在换掉
    if (!plugin?.installed) await api(`${path}/installation`, 'POST');
    if (!live()) return;
    await api(`${path}/connection/key`, 'POST', { key });
    if (!live()) return;
    saved();
    await reload();
  }, reload);
  const remove = () => act(async (live) => {
    await api(`/plugins/mine/${encodeURIComponent(id)}`, 'DELETE');
    if (!live()) return;
    navigate('/plugins', { replace: true, state }); // 换掉这条历史：后退时不会回到已经删掉的插件
    return true;
  }, reload);
  // 第三方的页面还在加载时点返回，就是不去了。要在换地址之前停下加载：换了再停就晚了，看到列表以后又会被带走。
  // 别的时候不能停：聊天里正在输出的回复也会被掐断。浏览器自己的后退不用管，它会取消加载
  const up = useUp('pluginsTitle');
  const back = () => {
    if (leaving.current) window.stop();
    up();
  };
  // 那句话写进聊天的输入框，由用户自己点发送。发之前常要加一句（「我只有周二周四有空」），发一句也要扣点
  const startPractice = (say: string) => {
    setDraft(withLine(draft, say));
    navigate('/');
  };
  // 不经过 act：授权没成功的原因可能还没机会显示
  const retry = <button disabled={busy} onClick={() => void run(() => reload())}>{t('retry')}</button>;
  const problem = (failure || error) && <p className="error" role="alert">{failure || error}{error && <> {retry}</>}</p>;
  return (
    <div className="page wide">
      <PageHeader title={plugin?.name ?? t('pluginsTitle')} parent="pluginsTitle" onBack={back} />
      <div className="plugins">
        {missing && <p>{t('pluginNotFound')}</p>}
        {!plugin && !missing && (error ? <p className="error">{error} {retry}</p> : <p className="weak">{t('loading')}</p>)}
        {plugin && (
          <div className="detailcols">
            <div>
            {refusal && <p className="error" role="alert">{t(refusal, { service })}</p>}
            <div className="row pluginhead">
              <PluginIcon icon={plugin.icon} size={48} />
              <div className="grow">
                <b>{plugin.name}</b>
                <PluginTags plugin={plugin} />
                <span className="intro">{plugin.intro}</span>
                {plugin.needsAccount && statusKnown && <PluginStatus plugin={plugin} named />}
              </div>
            </div>
            {plugin.market && <p className="weak">{t('marketAuthor', { name: plugin.market.authorName })}</p>}
            {plugin.market?.state === 'delisted' && <p className="warn">{t('marketDelistedNotice')}</p>}
            {plugin.market?.state === 'blocked' && <p className="error">{plugin.market.reason ? t('marketBlockedNotice', { reason: plugin.market.reason }) : t('marketBlockedNoReason')}</p>}
            {planStart && <div className="ops"><button className="primary" disabled={busy} onClick={() => startPractice(planStart)}>{t('pluginStartPractice')}</button></div>}
            <p className="notes">{plugin.description}</p>
            {!off && <>
            <h3>{t('pluginDataLocation')}</h3>
            <p>{plugin.dataLocation}</p>
            {plugin.willDo.length > 0 && <><h3>{t('pluginWillDo')}</h3>
              <ul>{plugin.willDo.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            {plugin.installed && plugin.reminder && <p className="weak"><RingsHere /></p>}
            {plugin.cannotDo.length > 0 && <><h3>{t('pluginCannotDo')}</h3>
              <ul>{plugin.cannotDo.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            </>}
            </div>
            <div>
            <div className="ops">
              {plugin.connection === 'needs_reauth' && statusKnown && <p className="warn">{t('pluginNeedsReauthWarning', { service })}</p>}
              {keyGuide
                ? <KeyConnect service={service} guide={keyGuide} busy={busy} problem={problem} onSubmit={(key, saved) => void connectWithKey(key, saved)} />
                : problem}
              {toConnect && !keyGuide && <button className="primary" disabled={busy} onClick={() => void authorize()}>{t('pluginConnect', { service })}</button>}
              {!toConnect && !off && !plugin.installed && (!plugin.market || plugin.market.state === 'listed') &&
                <button className="primary" disabled={busy} onClick={() => void change('POST', 'installation')}>{t('pluginInstall')}</button>}
              {!toConnect && !off && plugin.installed &&
                <Link className={planStart ? undefined : 'primary'} to={`/plugin/${encodeURIComponent(id)}`} state={state} aria-disabled={busy}
                  onClick={(e) => { if (busy) e.preventDefault(); }}>{t('pluginOpen')}</Link>}
              {!toConnect && plugin.installed && plugin.needsAccount && (!off || plugin.connection === 'connected') &&
                <button disabled={busy} onClick={() => setAsking('disconnect')}>{t('pluginDisconnect')}</button>}
              {plugin.mine && canCreate && !off && !plugin.id.startsWith('r-') && <Link to={`${path}/edit`} state={state} aria-disabled={busy} onClick={(e) => { if (busy) e.preventDefault(); }}>{t('pluginEdit')}</Link>}
              {plugin.installed && <button disabled={busy} onClick={() => setAsking('uninstall')}>{t('pluginUninstall')}</button>}
              {plugin.market && !off && plugin.installed && (reportDone ? <span>{t('marketReportSuccess')}</span> : <ReportButton pluginId={id} onSuccess={() => setReportDone(true)} />)}
              {plugin.mine && <button className="error" disabled={busy} onClick={() => setAsking('remove')}>{t('remove')}</button>}
            </div>
            {plugin.mine && !off && hasMarket && <AuthorSection pluginId={id} status={mineMarket} reload={reloadMineMarket} />}
            </div>
          </div>
        )}
      </div>
      {plugin && asking === 'uninstall' && (
        <Confirm title={t('pluginUninstallTitle', { name: plugin.name })} danger action={t('pluginUninstall')}
          body={t(plugin.kind === 'plan' ? 'pluginUninstallConfirmPlan' : 'pluginUninstallConfirm')} also={plugin.kind !== 'plan' && plugin.hasPlan ? t('pluginUninstallConfirmPlan') : undefined} note={note}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'installation'); }} />
      )}
      {plugin && asking === 'disconnect' && (
        <Confirm title={t('pluginDisconnect')} action={t('pluginDisconnect')} body={t('pluginDisconnectConfirm', { service })}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'connection'); }} />
      )}
      {plugin && asking === 'remove' && (
        <Confirm title={plugin.name} danger action={t('remove')} body={t('pluginDeleteConfirm')} also={plugin.hasPlan ? t('pluginDeletePlanNote') : undefined} extra={mineMarket?.state === 'listed' ? t('marketDeleteNote') : undefined} note={note}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void remove(); }} />
      )}
    </div>
  );
}

export function PluginDetail({ userId }: { userId: string }) {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} userId={userId} />;
}
