import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { useComeback } from '../comeback';
import { t } from '../i18n';
import { PluginSummary } from '../plugins/types';
import { User } from '../types';
import { PageHeader } from './PageHeader';

// 点了插件提醒到的那一页：和主页同一段对话，最下面是插件在问的那句，回一句就行。和手机 plugin_ask_page.dart 一样
function Asking({ id, user }: { id: string; user: User }) {
  const { data, error, reload } = useLoad<PluginSummary[]>('/plugins');
  const { messages, loadHistory, refresh } = useChat();
  const [answered, setAnswered] = useState(false);
  const [at] = useState(() => new Date().toISOString());
  const [retrying, setRetrying] = useState(false);
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useComeback(() => { void reload(); refresh(); });
  const retry = async () => {
    setRetrying(true);
    await reload();
    setRetrying(false);
  };
  const plugin = data?.find((p) => p.id === id && p.installed && p.reminder), text = plugin?.reminder?.text;
  const asking = text !== undefined && !answered;
  return (
    <div className="app page">
      <PageHeader title={plugin?.name ?? t('pluginAskTitle')} fallback="/" />
      {!data && <p className="lead">{error && !retrying ? <span className="error">{error} <button onClick={() => void retry()}>{t('retry')}</button></span> : <span className="weak">{t('loading')}</span>}</p>}
      {data && !plugin && <p className="gone">{t('pluginAskGone')}</p>}
      {data && <Chat user={user} entry="plugin_ask" hint={t(asking ? 'pluginAskHint' : 'inputHint')} question={asking ? { pluginId: id, text, at, onAnswered: setAnswered } : undefined} />}
    </div>
  );
}

// 每点一次提醒都重新问：同一个插件，第二天又点开也是
export function Ask({ user }: { user: User }) {
  const { id = '' } = useParams();
  const { key } = useLocation();
  return <Asking key={`${id} ${key}`} id={id} user={user} />;
}
