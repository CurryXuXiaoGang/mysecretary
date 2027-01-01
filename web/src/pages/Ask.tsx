import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { todayKey } from '../calendar/model';
import { useLoad } from '../calendar/useLoad';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { t } from '../i18n';
import { PluginSummary } from '../plugins/types';
import { User } from '../types';
import { PageHeader } from './PageHeader';

// 点了插件提醒到的那一页：和主页同一段对话，最下面是插件在问的那句，回一句就行。和手机 plugin_ask_page.dart 一样
function Asking({ id, user }: { id: string; user: User }) {
  const { data, error, reload } = useLoad<PluginSummary[]>('/plugins');
  const { messages, replies, answered, loadHistory, refresh } = useChat();
  const { key } = useLocation();
  const [visit] = useState(() => `${id} ${key === 'default' ? todayKey() : key}`); // 哪一次点开的。直接打开地址的没有编号，按天算
  const [at] = useState(() => new Date().toISOString());
  const [retrying, setRetrying] = useState(false);
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useChanged(replies, reload); // 在这里说了「清理数据」，插件就没了；人回来也走这里
  useComeback(() => refresh());
  const retry = async () => {
    setRetrying(true);
    await reload();
    setRetrying(false);
  };
  const plugin = data?.find((p) => p.id === id && p.installed && p.reminder), text = plugin?.reminder?.text;
  const asking = text !== undefined && !answered.includes(visit);
  return (
    <div className="app page">
      <PageHeader title={plugin?.name ?? t('pluginAskTitle')} parent="navHome" fallback="/" />
      {!data && <p className="lead">{error && !retrying ? <span className="error">{error} <button onClick={() => void retry()}>{t('retry')}</button></span> : <span className="weak">{t('loading')}</span>}</p>}
      {data && !plugin && <p className="gone">{t('pluginAskGone')}</p>}
      {data && <Chat user={user} entry="plugin_ask" hint={t(asking ? 'pluginAskHint' : 'inputHint')} question={asking ? { visit, pluginId: id, text, at } : undefined} />}
    </div>
  );
}

// 每点一次提醒都重新问：同一个插件，第二天又点开也是
export function Ask({ user }: { user: User }) {
  const { id = '' } = useParams();
  const { key } = useLocation();
  return <Asking key={`${id} ${key}`} id={id} user={user} />;
}
