import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useLoad } from '../calendar/useLoad';
import { Confirm } from '../Confirm';
import { Key, t } from '../i18n';
import { leave } from '../plugins/leave';
import { PluginIcon, PluginStatus, PluginTags } from '../plugins/PluginIcon';
import { PluginDetail as Info } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { useConnectResult } from '../plugins/useConnectResult';
import { User } from '../types';
import { PageHeader } from './PageHeader';

// 授权没成功的原因。成功（ok）不在这里：连没连上只看服务端给的状态
const refusals = new Map<string | null, Key>([
  ['denied', 'connectDenied'], ['unavailable', 'connectUnavailable'], ['setupFailed', 'connectSetupFailed'], ['linkExpired', 'connectExpired'],
]);

function isHttps(url: string) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function Detail({ id, user }: { id: string; user: User }) {
  const path = `/plugins/${encodeURIComponent(id)}`;
  const { data, error, status, reload } = useLoad<Info>(path);
  const { busy, error: failure, run, reset, mine } = useAction(user.id);
  const [connect, setConnect] = useConnectResult();
  const [asking, setAsking] = useState<'uninstall' | 'disconnect' | 'remove' | null>(null);
  const navigate = useNavigate();
  const { state } = useLocation(); // 列表是从哪个入口进来的，带回去
  // 接口下的 builder、daily-cards 这些固定地址返回的不是插件
  const missing = status === 404 || (data !== undefined && data.id !== id);
  const plugin = missing ? undefined : data;
  const service = plugin?.serviceName ?? '';
  const refusal = plugin?.needsAccount ? refusals.get(connect) : undefined;
  const toConnect = plugin?.needsAccount && plugin.connection !== 'connected';

  // 在第三方的页面按后退回来时，浏览器可能原样恢复这一页：按钮还停在不可用，连接状态也可能变了
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted || !mine()) return;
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
  const change = (method: string, what: string) => act(async (live) => {
    await api(`${path}/${what}`, method);
    if (live()) await reload();
  });
  // 失败也重取：安装可能刚成功，也可能在别处被卸载了
  const authorize = () => act(async (live) => {
    if (!plugin?.installed) await api(`${path}/installation`, 'POST');
    if (!live()) return;
    const { authorizeUrl } = await api<{ authorizeUrl: string }>(`${path}/connection/start`, 'POST', { client: 'web' });
    if (!live()) return;
    if (!isHttps(authorizeUrl)) throw new Error(t('linkOpenFailed'));
    leave(authorizeUrl);
    return true;
  }, reload);
  const remove = () => act(async (live) => {
    await api(`/plugins/mine/${encodeURIComponent(id)}`, 'DELETE');
    if (!live()) return;
    navigate('/plugins', { replace: true, state }); // 换掉这条历史：后退时不会回到已经删掉的插件
    return true;
  });
  const retry = <button disabled={busy} onClick={() => void act(() => reload())}>{t('retry')}</button>;
  return (
    <div className="page">
      <PageHeader title={plugin?.name ?? t('pluginsTitle')} onBack={() => navigate('/plugins', { state })} />
      <div className="plugins">
        {missing && <p>{t('pluginNotFound')}</p>}
        {!plugin && !missing && (error ? <p className="error">{error} {retry}</p> : <p className="weak">{t('loading')}</p>)}
        {plugin && (
          <>
            {refusal && <p className="error" role="alert">{t(refusal, { service })}</p>}
            <div className="row pluginhead">
              <PluginIcon icon={plugin.icon} size={48} />
              <div className="grow">
                <b>{plugin.name}</b>
                <PluginTags plugin={plugin} />
                <span className="intro">{plugin.intro}</span>
                {plugin.needsAccount && <PluginStatus plugin={plugin} named />}
              </div>
            </div>
            <p className="notes">{plugin.description}</p>
            <h3>{t('pluginDataLocation')}</h3>
            <p>{plugin.dataLocation}</p>
            <h3>{t('pluginWillDo')}</h3>
            <ul>{plugin.willDo.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <h3>{t('pluginCannotDo')}</h3>
            <ul>{plugin.cannotDo.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <div className="ops">
              {plugin.connection === 'needs_reauth' && <p className="warn">{t('pluginNeedsReauthWarning', { service })}</p>}
              {(failure || error) && <p className="error" role="alert">{failure || error}{error && <> {retry}</>}</p>}
              {toConnect && <button className="primary" disabled={busy} onClick={() => void authorize()}>{t('pluginConnect', { service })}</button>}
              {!toConnect && !plugin.installed &&
                <button className="primary" disabled={busy} onClick={() => void change('POST', 'installation')}>{t('pluginInstall')}</button>}
              {!toConnect && plugin.installed &&
                <Link className="primary" to={`/plugin/${encodeURIComponent(id)}`} aria-disabled={busy}
                  onClick={(e) => { if (busy) e.preventDefault(); }}>{t('pluginOpen')}</Link>}
              {!toConnect && plugin.installed && plugin.needsAccount &&
                <button disabled={busy} onClick={() => setAsking('disconnect')}>{t('pluginDisconnect')}</button>}
              {plugin.installed && <button disabled={busy} onClick={() => setAsking('uninstall')}>{t('pluginUninstall')}</button>}
              {plugin.mine && <button className="error" disabled={busy} onClick={() => setAsking('remove')}>{t('remove')}</button>}
              {plugin.mine && <p className="weak">{t('pluginEditOnPhone')}</p>}
            </div>
          </>
        )}
      </div>
      {plugin && asking === 'uninstall' && (
        <Confirm title={t('pluginUninstallTitle', { name: plugin.name })} danger action={t('pluginUninstall')}
          body={t(plugin.kind === 'plan' ? 'pluginUninstallConfirmPlan' : 'pluginUninstallConfirm')}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'installation'); }} />
      )}
      {plugin && asking === 'disconnect' && (
        <Confirm title={t('pluginDisconnect')} action={t('pluginDisconnect')} body={t('pluginDisconnectConfirm', { service })}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'connection'); }} />
      )}
      {plugin && asking === 'remove' && (
        <Confirm title={plugin.name} danger action={t('remove')} body={t('pluginDeleteConfirm')}
          onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void remove(); }} />
      )}
    </div>
  );
}

export function PluginDetail({ user }: { user: User }) {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} user={user} />;
}
