import { ReactNode, Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../avatar';
import { dateKey } from '../calendar/model';
import { CopyButton } from '../copy';
import { getLang, t } from '../i18n';
import { PluginCard } from '../plugins/PluginCard';
import { shouldSend } from '../shouldSend';
import { Context, Message, User } from '../types';
import { ChatEntry, useChat } from './store';

export function MessageText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => {
        if (!line.trimStart().startsWith('·')) return <div key={i}>{line || '\u00a0'}</div>;
        const [title, ...rest] = line.trimStart().slice(1).split('·');
        const time = rest.join('·').trim();
        return <div key={i} className="taskline"><span className="grow">{title.trim()}</span>{time && <b>{time}</b>}</div>;
      })}
    </>
  );
}

function Bubble({ message, user, ref }: { message: Message; user?: User; ref?: Ref<HTMLDivElement> }) {
  const when = new Date(message.createdAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={message.role === 1 ? 'msg me' : 'msg'} ref={ref}>
      {message.role !== 1 && <Avatar kind="assistant" id={user?.assistantAvatar} size={32} />}
      <div className="bubble copyable">
        {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
        {message.content && (message.role === 1 ? message.content : <MessageText text={message.content} />)}
        {message.pluginCards?.map((record, i) => <PluginCard key={i} record={record} daily={message.isDailyCard} />)}
        <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{when}</span>
        {message.content && <CopyButton what="message" text={message.content} />}
      </div>
      {message.role === 1 && <Avatar kind="user" id={user?.userAvatar} size={32} />}
    </div>
  );
}

const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标签
// 消息区滚到哪里算「最新处」。平时是最底下。最后是每日卡片时只到它的开头：卡片常常比消息区还高，
// 滚到底会把上面的问候或回答顶出画面。上面那条太长、放不下它的全部时，露出它的结尾和卡片的开头
const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
  card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;

type Draft = [string, (value: string) => void];
type Props = { entry?: ChatEntry; context?: Context; hint: string; draft?: Draft; user?: User };
export function Chat({ entry = 'chat', context, hint, draft: kept, user }: Props) {
  const chat = useChat();
  const own = useState('');
  const [draft, setDraft] = kept ?? own;
  const [warning, setWarning] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ el: HTMLElement; top: number } | null>(null); // 加载更早前的第一条消息及其位置
  const stick = useRef(true); // 停在最新处时才跟着新内容滚
  const passed = useRef(false); // 用户翻过了每日卡片的开头，已经翻到最底下
  const height = useRef(0); // 消息区当前高度
  const card = useRef<HTMLDivElement>(null); // 最后那批每日卡片的第一张
  const above = useRef<HTMLDivElement>(null); // 它上面那条消息
  const follow = useCallback(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = newest(el, card.current, above.current);
  }, []);
  // 消息区自己变高变矮时（任务详情加载完、手机键盘弹出、转屏）也要停在原来的地方：最底下，或者每日卡片的开头
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (passed.current) el.scrollTop = el.scrollHeight;
      else follow();
      height.current = el.clientHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [follow]);
  // 每日卡片等用户看得到聊天才放出来。去了别的页面、切到别的浏览器标签页都算看不到
  const { setVisible } = chat;
  useEffect(() => {
    const tell = () => setVisible(document.visibilityState === 'visible');
    tell();
    document.addEventListener('visibilitychange', tell);
    return () => {
      document.removeEventListener('visibilitychange', tell);
      setVisible(false);
    };
  }, [setVisible]);
  const firstId = chat.messages[0]?.id;
  const last = chat.messages[chat.messages.length - 1];
  const day = (m: Message) => dateKey(new Date(m.createdAt));
  // 最后那批每日卡片从第几条开始；最后不是每日卡片时就是总条数。前一天的不算同一批
  const tail = chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
  const aboveId = chat.messages[tail - 1]?.id;

  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error]);
  useLayoutEffect(() => {
    // 原来的第一条下移了多少就滚多少，阅读位置不动；下面同时变长不影响
    const a = anchor.current;
    if (box.current && a?.el.isConnected) box.current.scrollTop += a.el.offsetTop - a.top;
    anchor.current = null;
  }, [firstId]);

  const submit = () => {
    const text = draft.trim();
    if (!text || chat.streaming || chat.noCredits) return;
    if (text.length > 500) return setWarning(t('tooLong'));
    setDraft('');
    setWarning('');
    stick.current = true;
    void chat.send(text, context, entry);
  };

  const rows: ReactNode[] = chat.messages.map((m, i) =>
    <Bubble key={m.id} message={m} user={user} ref={i === tail ? card : i === tail - 1 ? above : undefined} />);
  // 正在输出的回答、出错的原因接着上面的问题，不能跟在每日卡片后面：那里在画面外
  rows.splice(tail, 0,
    chat.streaming && <div key="streaming" className="msg"><Avatar kind="assistant" id={user?.assistantAvatar} size={32} /><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>,
    chat.error && <p key="error" className="error">{chat.error}</p>);

  return (
    <div className="main">
      <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
      {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
      <div className="msgs" ref={box} onScroll={(e) => {
        const el = e.currentTarget;
        // 高度刚变、还没重新停好时到达的滚动事件不代表用户往上翻
        if (typeof ResizeObserver === 'undefined' || el.clientHeight === height.current) {
          const end = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          const beyond = el.scrollTop - newest(el, card.current, above.current); // 浏览器缩放时会差不到 1
          stick.current = end || Math.abs(beyond) < 2;
          passed.current = end && beyond >= 2;
        }
        const first = el.querySelector<HTMLElement>('.msg');
        if (el.scrollTop > 40 || !chat.hasMore || anchor.current || !first) return;
        anchor.current = { el: first, top: first.offsetTop };
        // 什么都没补进来时清掉记录，免得下次错用
        void chat.loadOlder().then((added) => { if (!added) anchor.current = null; });
      }}>
        {rows}
      </div>
      {warning && <div className="banner">{warning}</div>}
      <div className="composer">
        <textarea rows={1} aria-label={hint} value={draft} disabled={chat.noCredits}
          placeholder={chat.noCredits ? t('noCreditsHint') : hint}
          onChange={(e) => { setDraft(e.target.value); setWarning(''); }}
          onKeyDown={(e) => {
            if (!shouldSend({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
            e.preventDefault();
            submit();
          }} />
        <button className="primary" disabled={chat.streaming || chat.noCredits} onClick={submit}>{t('send')}</button>
      </div>
    </div>
  );
}
