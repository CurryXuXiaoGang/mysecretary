import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useLoad } from '../calendar/useLoad';
import { useComeback } from '../comeback';
import { Dialog } from '../Dialog';
import { t } from '../i18n';
import { Market } from '../plugins/Market';
import { PluginIcon, PluginStatus, PluginTags } from '../plugins/PluginIcon';
import { PluginSummary } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { useConnectResult } from '../plugins/useConnectResult';
import { PageHeader } from './PageHeader';

export function Plugins() {
  const { data, error, reload } = useLoad<PluginSummary[]>('/plugins');
  const builder = useLoad<{ canCreate: boolean; canRemote?: boolean; market?: boolean }>('/plugins/builder');
  const canCreate = builder.data?.canCreate; // 没取到就没有「新建插件」，不提示
  const hasMarket = builder.data?.market;
  const refresh = () => {
    if (canCreate === undefined) void builder.reload();
    return reload();
  };
  const [connect] = useConnectResult();
  // from：从哪个入口进来的，返回去那里。不用上一页：上一页可能是详情，也可能是第三方的授权页
  const { state } = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab'); // null = 我的插件，'market' = 市场
  const setTab = (t: 'mine' | 'market') => setSearchParams(t === 'market' ? { tab: 'market' } : {}, { replace: false });
  const [asking, setAsking] = useState<PluginSummary | null>(null); // 点开的那个读不出来的插件
  const [target, setTarget] = useState(''); // 最近一次删的是哪个，失败原因显示在它那一行
  const { busy, error: failure, run } = useAction();
  useComeback(() => { if (!busy) void refresh(); }); // 可能刚在手机上装过

  // 失败也重取：可能已经在手机上删掉了
  const remove = (id: string) => run(async (live) => {
    setAsking(null);
    setTarget(id);
    await api(`/plugins/mine/${encodeURIComponent(id)}`, 'DELETE');
    if (live()) await reload();
  }, reload);
  const chevron = <span className="weak" aria-hidden>›</span>;
  const row = (p: PluginSummary) => {
    const detail = `/plugins/${encodeURIComponent(p.id)}`;
    const body = (
      <>
        <PluginIcon icon={p.icon} />
        <span className="grow">
          <b>{p.name}</b>
          <PluginTags plugin={p} />
          {p.needsAccount && !p.installed && !p.unavailable && <span className="tag">{t('pluginNeedsAccount')}</span>}
          <span className="intro">{p.intro}</span>
          {p.needsAccount && p.installed && <PluginStatus plugin={p} />}
        </span>
      </>
    );
    // 还不知道能不能新建的也进编辑：那边等知道了再说，不能让人以为只有删掉这一条路
    if (p.needsFix && canCreate !== false) return <li key={p.id}><Link className="open" to={`${detail}/edit`} state={state}>{body}{chevron}</Link></li>;
    if (p.needsFix) {
      // 内容读不出来，它的详情和页面都打不开
      return (
        <li key={p.id}>
          <button className="open" onClick={() => setAsking(p)}>{body}{chevron}</button>
          {p.id === target && failure && <p className="error" role="alert">{failure}</p>}
        </li>
      );
    }
    if (!p.installed || p.unavailable) return <li key={p.id}><Link className="open" to={detail} state={state}>{body}{chevron}</Link></li>;
    return (
      <li key={p.id}>
        <Link className="open" to={`/plugin/${encodeURIComponent(p.id)}`} state={state}>{body}</Link>
        <Link className="manage" to={detail} state={state} aria-label={`${t('pluginManage')} ${p.name}`}>{t('pluginManage')}</Link>
      </li>
    );
  };
  const group = (title: string, items: PluginSummary[]) => (
    <section aria-label={title}>
      <h3>{title}</h3>
      {items.length ? <ul className="card group list">{items.map(row)}</ul> : <p className="weak">{t('pluginsEmpty')}</p>}
    </section>
  );
  const rest = data?.filter((p) => !p.installed && !p.unavailable) ?? [];

  return (
    <div className="page">
      <PageHeader title={t('pluginsTitle')} onBack={() => navigate(state?.from ?? '/')}>
        {canCreate && <Link to="/plugins/new" state={state}>{t('pluginBuilderNew')}</Link>}
        {canCreate === false && builder.data?.canRemote && <Link to="/plugins/new?remote=1" state={state}>{t('remoteEntry')}</Link>}
      </PageHeader>
      {hasMarket && (
        <div className="mktabs">
          <button aria-pressed={tab !== 'market'} onClick={() => setTab('mine')}>{t('marketTabMine')}</button>
          <button aria-pressed={tab === 'market'} onClick={() => setTab('market')}>{t('marketTabMarket')}</button>
        </div>
      )}
      {tab === 'market' ? <Market navState={state} /> : (
      <div className="plugins">
        {/* 这里不知道是哪家服务，说不出更具体的原因 */}
        {connect !== null && <p className="error" role="alert">{t(connect === 'linkExpired' ? 'connectExpired' : 'errorGeneric')}</p>}
        {error && <p className="error">{error} <button disabled={busy} onClick={() => void run(refresh)}>{t('retry')}</button></p>}
        {!data && !error && <p className="weak">{t('loading')}</p>}
        {data && group(t('pluginsInstalled'), data.filter((p) => p.installed || p.unavailable))}
        {rest.length > 0 && group(t('pluginsNotInstalled'), rest)}
      </div>
      )}
      {asking && (
        <Dialog title={asking.name} onClose={() => setAsking(null)}>
          <p>{t('pluginNeedsFixHint')}</p>
          <p className="weak">{t('pluginDeleteConfirm')}</p>
          <div className="actions">
            <button onClick={() => setAsking(null)} autoFocus>{t('cancel')}</button>
            <button className="error" disabled={busy} onClick={() => void remove(asking.id)}>{t('remove')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
