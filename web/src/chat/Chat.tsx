import { ReactNode, Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../avatar';
import { dateKey } from '../calendar/model';
import { CopyButton } from '../copy';
import { t } from '../i18n';
import { PluginCard } from '../plugins/PluginCard';
import { Context, Message, Question, User } from '../types';
import { ReadAloud } from '../voice/ReadAloud';
import { Composer } from './Composer';
import { DraftState, NOTHING } from './draft';
import { NoCredits } from './NoCredits';
import { useChat } from './store';
import { messageTime } from './time';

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
  return (
    <div className={message.role === 1 ? 'msg me' : 'msg'} data-id={message.id} ref={ref}>
      {message.role !== 1 && <Avatar kind="assistant" id={user?.assistantAvatar} size={32} />}
      <div className="bubble copyable">
        {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
        {message.content && (message.role === 1 ? message.content : <MessageText text={message.content} />)}
        {message.pluginCards?.map((record, i) => <PluginCard key={i} record={record} daily={message.isDailyCard} />)}
        <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{messageTime(message.createdAt)}</span>
        {message.content && <CopyButton what="message" text={message.content} />}
      </div>
      {message.role === 1 && <Avatar kind="user" id={user?.userAvatar} size={32} />}
    </div>
  );
}

const bubbles = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-id]')];
const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标签
// 消息区滚到哪里算「最新处」。平时是最底下。最后是每日卡片时只到它的开头：卡片常常比消息区还高，
// 滚到底会把上面的问候或回答顶出画面。上面那条太长、放不下它的全部时，露出它的结尾和卡片的开头
const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
  card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;

type Props = { context?: Context; hint: string; draft?: DraftState; question?: Question; entry?: string; user?: User; home?: boolean; taps?: number };
export function Chat({ context, hint, draft, question, entry, ...rest }: Props) {
  const own = useState(NOTHING);
  return (
    <div className="main">
      <Messages {...rest} question={question} />
      <Composer context={context} hint={hint} draft={draft ?? own} question={question} entry={entry} />
    </div>
  );
}

// 状态、横幅和消息。home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处。
// question：插件在问的那句，没回之前画在最下面，不算聊天记录
export function Messages({ user, home, taps = 0, question }: Pick<Props, 'user' | 'home' | 'taps' | 'question'>) {
  const chat = useChat();
  const box = useRef<HTMLDivElement>(null);
  const first = useRef<{ el: HTMLElement; top: number } | null>(null); // 现在的第一条消息和它的位置
  const stick = useRef(true); // 停在最新处时才跟着新内容滚
  const passed = useRef(false); // 用户翻过了每日卡片的开头，已经翻到最底下
  const returning = useRef(home); // 刚回到主页，还没停到原来那条
  const height = useRef(0); // 消息区当前高度
  const card = useRef<HTMLDivElement>(null); // 最后那批每日卡片的第一张
  const above = useRef<HTMLDivElement>(null); // 它上面那条消息
  const follow = useCallback(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = newest(el, card.current, above.current);
  }, []);
  // 记录画出来以后，停到离开时的那一条；它已经不在了就照旧停在最新处。从插件页回来的，记录回来以后才换：接不上时停在新的中间
  const { placeRef } = chat;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !returning.current || !chat.messages.length) return;
    returning.current = false;
    const at = placeRef.current;
    const row = at && bubbles(el).find((m) => m.dataset.id === at.id);
    if (!row) return;
    stick.current = false;
    el.scrollTop = row.offsetTop + at.offset;
  }, [chat.messages, placeRef]);
  // 离开主页时记下最上面露出来的是哪条；停在最新处的不记。
  // 要到离开时才记：刚发的那句存进服务端以后换了编号，滚动时记下的就对不上了
  useLayoutEffect(() => {
    const el = box.current;
    if (!home || !el) return;
    return () => {
      const latest = stick.current && !passed.current; // 翻过了每日卡片的开头、一直到最底下的，也要记
      const top = latest ? undefined : bubbles(el).find((m) => m.offsetTop + m.offsetHeight > el.scrollTop);
      placeRef.current = top ? { id: top.dataset.id!, offset: el.scrollTop - top.offsetTop } : null;
    };
  }, [home, placeRef]);
  // 消息撑不满窗口就没有滚动条，更早的翻不出来：接着取，直到能滚动或者取完。取不到就停下，原因已经写出来
  const { hasMore, loading, loadOlder, error } = chat;
  const fill = useCallback(() => {
    const el = box.current;
    if (el && hasMore && !loading && !error && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight) void loadOlder();
  }, [hasMore, loading, loadOlder, error]);
  const latestFill = useRef(fill);
  useEffect(() => { latestFill.current = fill; });
  // 消息区自己变高变矮时（任务详情加载完、手机键盘弹出、转屏）也要停在原来的地方：最底下，或者每日卡片的开头
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (passed.current) el.scrollTop = el.scrollHeight;
      else follow();
      height.current = el.clientHeight;
      latestFill.current();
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
  // 最后那批每日卡片从第几条开始；最后不是每日卡片时就是总条数。前一天的不算同一批。下面还有一句在问的，也不算在最后
  const tail = question ? chat.messages.length : chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
  const aboveId = chat.messages[tail - 1]?.id;

  // 刚发出一句、又点了一次「聊天」：翻着旧消息的也回到最新处。回来时本来就在回复的不算
  const { streaming } = chat;
  const before = useRef({ taps, streaming });
  useLayoutEffect(() => {
    if (taps !== before.current.taps || (streaming && !before.current.streaming)) stick.current = true;
    before.current = { taps, streaming };
  }, [taps, streaming]);
  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error, taps, question?.text]);
  useLayoutEffect(() => {
    // 补进更早的消息：原来的第一条下移了多少就滚多少，阅读位置不动；下面同时变长不影响
    const el = box.current!, was = first.current;
    if (was?.el.isConnected && (!stick.current || passed.current)) el.scrollTop += was.el.offsetTop - was.top;
    else follow();
    const now = el.querySelector<HTMLElement>('.msg');
    first.current = now && { el: now, top: now.offsetTop };
  }, [follow, firstId]);
  useEffect(fill, [fill, firstId]);

  // 没得到回答的原因写在那一句正下面，那一句已经清空掉的写在最后。正在输出的回答、记录没取到的原因接着上面的问题，不能跟在每日卡片后面：那里在画面外
  const { failure } = chat, shown = chat.messages.some((m) => m.id === failure?.id);
  const why = (text: string) => <p key="error" className="error">{text}</p>;
  const latest = [
    chat.streaming && <div key="streaming" className="msg"><Avatar kind="assistant" id={user?.assistantAvatar} size={32} /><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>,
    (failure ? !shown && why(failure.text) : chat.loadError && why(chat.loadError)),
  ];
  const rows: ReactNode[] = chat.messages.flatMap((m, i) => [
    ...(i === tail ? latest : []),
    <Bubble key={m.id} message={m} user={user} ref={i === tail ? card : i === tail - 1 ? above : undefined} />,
    m.id === failure?.id && why(failure.text),
  ]);
  if (tail === chat.messages.length) rows.push(...latest);
  if (question) rows.push(<Bubble key="question" message={{ id: 'question', role: 2, content: question.text, createdAt: question.at }} user={user} />);

  return (
    <>
      <div className="row chatstate"><span className="weak grow">{chat.streaming ? chat.status || t('thinking') : t('idle')}</span><ReadAloud /></div>
      {chat.noCredits && <NoCredits />}
      <div className="msgs" ref={box} onScroll={(e) => {
        const el = e.currentTarget;
        // 高度刚变、还没重新停好时到达的滚动事件不代表用户往上翻
        if (typeof ResizeObserver === 'undefined' || el.clientHeight === height.current) {
          const end = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          const beyond = el.scrollTop - newest(el, card.current, above.current); // 浏览器缩放时会差不到 1
          stick.current = end || Math.abs(beyond) < 2;
          passed.current = end && beyond >= 2;
        }
        if (el.scrollTop <= 40) void chat.loadOlder();
      }}>
        {chat.loading && <p className="weak loading"><span>{t('loading')}</span></p>}
        {rows}
      </div>
    </>
  );
}
