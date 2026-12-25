import { useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../avatar';
import { CopyButton } from '../copy';
import { getLang, t } from '../i18n';
import { CardItem, Context, Message, User } from '../types';
import { Chart } from './Chart';
import { useChat } from './store';

// oxlint-disable-next-line react/only-export-components
export const shouldSend = (e: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }) =>
  e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;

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

// 与手机端一致：有全文用全文，否则标题、正文、链接网址各一行
const cardCopy = (c: CardItem) => c.copy_text || [c.title, c.body, c.link?.url].filter(Boolean).join('\n');

function Bubble({ message, user }: { message: Message; user?: User }) {
  const when = new Date(message.createdAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={message.role === 1 ? 'msg me' : 'msg'}>
      {message.role !== 1 && <Avatar kind="assistant" id={user?.assistantAvatar} size={32} />}
      <div className="bubble copyable">
        {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
        {message.role === 1 ? message.content : <MessageText text={message.content} />}
        {/* 插件卡片本批只读 */}
        {message.pluginCards?.map(({ pluginId, pluginName, card }, n) => (
          <div key={`${pluginId}-${n}`} className="card">
            <b>{card.title ?? pluginName}</b>
            {card.blocks.map((b, i) => {
              if (b.type === 'card_list') return b.items.map((item, j) => (
                <div key={`${i}-${j}`} className="copyable">
                  {item.title} <span className="weak">{[item.body, item.meta].filter(Boolean).join(' · ')}</span>
                  {cardCopy(item) && <CopyButton text={cardCopy(item)} />}
                </div>
              ));
              if (b.type === 'chart') return <Chart key={i} chart={b} />;
              // 不认识的积木没有 text，跳过
              return b.text && <div key={i} className="copyable">{b.text}<CopyButton text={b.text} /></div>;
            })}
          </div>
        ))}
        <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{when}</span>
        {message.content && <CopyButton text={message.content} />}
      </div>
      {message.role === 1 && <Avatar kind="user" id={user?.userAvatar} size={32} />}
    </div>
  );
}

type Draft = [string, (value: string) => void];
export function Chat({ context, hint, draft: kept, user }: { context?: Context; hint: string; draft?: Draft; user?: User }) {
  const chat = useChat();
  const own = useState('');
  const [draft, setDraft] = kept ?? own;
  const [warning, setWarning] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ el: HTMLElement; top: number } | null>(null); // 加载更早前的第一条消息及其位置
  const stick = useRef(true); // 贴着底部时才跟着新内容滚
  // 消息区自己变高变矮时（任务详情加载完、手机键盘弹出）也要贴住底部
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      height.current = el.clientHeight;
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const height = useRef(0); // 消息区当前高度
  const firstId = chat.messages[0]?.id;
  const lastId = chat.messages[chat.messages.length - 1]?.id;

  useLayoutEffect(() => {
    if (box.current && stick.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId, chat.partial, chat.error]);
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
    void chat.send(text, context);
  };

  return (
    <div className="main">
      <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
      {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
      <div className="msgs" ref={box} onScroll={(e) => {
        const el = e.currentTarget;
        // 高度刚变、还没重新贴底时到达的滚动事件不代表用户往上翻
        if (typeof ResizeObserver === 'undefined' || el.clientHeight === height.current) {
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }
        const first = el.querySelector<HTMLElement>('.msg');
        if (el.scrollTop > 40 || !chat.hasMore || anchor.current || !first) return;
        anchor.current = { el: first, top: first.offsetTop };
        // 什么都没补进来时清掉记录，免得下次错用
        void chat.loadOlder().then((added) => { if (!added) anchor.current = null; });
      }}>
        {chat.messages.map((m) => <Bubble key={m.id} message={m} user={user} />)}
        {chat.streaming && <div className="msg"><Avatar kind="assistant" id={user?.assistantAvatar} size={32} /><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>}
        {chat.error && <p className="error">{chat.error}</p>}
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
