import { useLayoutEffect, useRef, useState } from 'react';
import { getLang, t } from '../i18n';
import { Context, Message } from '../types';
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

function Bubble({ message }: { message: Message }) {
  const when = new Date(message.createdAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={message.role === 1 ? 'msg me' : 'msg'}>
      <div className="bubble">
        {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
        {message.role === 1 ? message.content : <MessageText text={message.content} />}
        {/* 插件卡片本批只读 */}
        {message.pluginCards?.map(({ pluginId, pluginName, card }) => (
          <div key={pluginId} className="card">
            <b>{card.title ?? pluginName}</b>
            {card.blocks.map((b, i) => b.type === 'card_list'
              ? b.items?.map((item, j) => <div key={`${i}-${j}`}>{item.title} <span className="weak">{item.body ?? item.meta}</span></div>)
              : <div key={i}>{b.text}</div>)}
          </div>
        ))}
        <div style={{ fontSize: 11, opacity: 0.6 }}>{when}</div>
      </div>
    </div>
  );
}

export function Chat({ context, hint }: { context?: Context; hint: string }) {
  const chat = useChat();
  const [draft, setDraft] = useState('');
  const [warning, setWarning] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(0); // 加载更早消息前的高度
  const firstId = chat.messages[0]?.id;
  const lastId = chat.messages[chat.messages.length - 1]?.id;

  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId, chat.partial, chat.error]);
  useLayoutEffect(() => {
    // 按新增的高度下移，阅读位置不动
    if (box.current && before.current) box.current.scrollTop += box.current.scrollHeight - before.current;
    before.current = 0;
  }, [firstId]);

  const submit = () => {
    const text = draft.trim();
    if (!text || chat.streaming || chat.noCredits) return;
    if (text.length > 500) return setWarning(t('tooLong'));
    setDraft('');
    setWarning('');
    void chat.send(text, context);
  };

  return (
    <div className="main">
      <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
      {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
      <div className="msgs" ref={box} onScroll={(e) => {
        if (e.currentTarget.scrollTop > 40 || !chat.hasMore || before.current) return;
        before.current = e.currentTarget.scrollHeight;
        // 什么都没补进来时清掉记录，免得下次错用
        void chat.loadOlder().then((added) => { if (!added) before.current = 0; });
      }}>
        {chat.messages.map((m) => <Bubble key={m.id} message={m} />)}
        {chat.streaming && <div className="msg"><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>}
        {chat.error && <p className="error">{chat.error}</p>}
      </div>
      {warning && <div className="banner">{warning}</div>}
      <div className="composer">
        <textarea rows={1} aria-label={hint} value={draft} disabled={chat.noCredits}
          placeholder={chat.noCredits ? t('noCreditsHint') : hint}
          onChange={(e) => setDraft(e.target.value)}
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
