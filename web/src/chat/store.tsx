import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { api, ApiError, authFetch, testMode } from '../api';
import { todayKey } from '../calendar/model';
import { t } from '../i18n';
import { markShown, shownToday } from '../plugins/daily';
import { PluginCardRecord } from '../plugins/types';
import { Context, Message, Task, User } from '../types';
import { pickGreeting } from './greeting';
import { isLocal, mergeLatest } from './merge';
import { readSse } from './sse';

// 从哪个输入框发的，给使用统计用：带着日期或任务的是内嵌框
const entryOf = (context?: Context) =>
  context?.type === 'calendar' ? 'calendar_inline' : context?.type === 'task' ? 'task_inline' : 'chat';
const noop = () => {};
let seq = 0;
const local = (role: 1 | 2, content: string, extra: Partial<Message> = {}): Message =>
  ({ id: `local_${++seq}`, role, content, createdAt: new Date().toISOString(), ...extra });

function useChatState(onReset: () => void) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [noCredits, setNoCredits] = useState(false);
  const [replies, setReplies] = useState(0);
  const draft = useState(''); // 主页输入框：去别的页面再回来还在
  const list = useRef<Message[]>([]); // 与 messages 同步更新，异步回调里读到的总是最新的
  const loaded = useRef(false);
  const busy = useRef(false);
  const sent = useRef(0);
  const loading = useRef(false);
  const opening = useRef<Promise<void> | null>(null);
  const greetedSlot = useRef('');
  const asTest = useRef(testMode.on()); // 这份聊天是哪个账户的（换账户会整个重建）
  const ended = useRef(0); // 最近结束的是第几次发送，记录也重读完才算。和 sent 不同就是正在回复
  const resets = useRef(0); // 清空过几次测试数据
  const visible = useRef(false); // 用户看得到聊天
  const fetchingDaily = useRef(false);
  const placeDaily = useRef(noop); // 把取到的每日卡片放进列表。还不到时候就先不动，下次再调

  const update = useCallback((next: Message[]) => {
    list.current = next;
    setMessages(next);
  }, []);
  const append = useCallback((m: Message) => update([...list.current, m]), [update]);

  const loadLatest = useCallback(async () => {
    const page = await api<Message[]>('/chat/messages?limit=20');
    const initial = !loaded.current;
    const merged = mergeLatest(list.current, page, initial);
    loaded.current = true;
    update(merged.messages);
    if (merged.reset) setHasMore(page.length >= 20);
  }, [update]);
  const loadQuota = useCallback(
    () => api<{ balance: number }>('/billing/quota').then((q) => setNoCredits(q.balance <= 0), () => {}), []);

  const greet = useCallback(async (user: User, before: number) => {
    // 用户已经开口了就不再问候
    // 账户已经换掉时也停下：这份问候不会显示，不能占掉它当天的记录
    const talking = () => busy.current || sent.current !== before;
    if (talking()) return;
    const now = new Date();
    // 同一两小时内来回切换页面，不接着问候进展
    const slot = `${now.toDateString()}:${Math.floor(now.getHours() / 2)}`;
    const kind = pickGreeting(now, user, user.id, greetedSlot.current === slot);
    if (!kind) return;
    let text = t(kind === 'evening' ? 'greetEvening' : 'greetProgress');
    if (kind === 'morning') {
      const tasks = await api<{ tasks: Task[] }>('/tasks/today').then((r) => r.tasks, () => null);
      if (!tasks || talking()) return;
      const titles = tasks.slice(0, 3).map((x) => `• ${x.title}${x.startTime ? t('greetAt', { time: x.startTime }) : ''}`).join('\n');
      const more = tasks.length > 3 ? `\n${t('greetTotal', { count: tasks.length })}` : '';
      text = tasks.length ? t('greetMorning', { titles, more }) : t('greetEmpty');
    }
    greetedSlot.current = slot;
    append(local(2, text, { isProactiveGreeting: true }));
  }, [append]);

  const fetchDailyCards = useCallback(async (userId: string) => {
    const before = resets.current;
    // 账户没换、测试数据没清空，今天也还没显示过（可能是另一个标签页显示的）
    const due = () => testMode.on() === asTest.current && resets.current === before && !shownToday(userId, new Date());
    if (fetchingDaily.current || !due()) return;
    fetchingDaily.current = true;
    // 没取到不提示，也不算显示过，下次打开主页再取
    const cards = await api<PluginCardRecord[]>('/plugins/daily-cards').catch(() => []);
    fetchingDaily.current = false;
    if (!cards.length) return;
    const day = todayKey();
    placeDaily.current = () => {
      // 放进列表就算显示过，所以要等用户看得到。正在回复时也等着，不插在问题和回答中间
      if (!visible.current || ended.current !== sent.current) return;
      placeDaily.current = noop;
      if (!due() || day !== todayKey()) return; // 隔夜的不要了，再打开主页会取当天的
      update([...list.current, ...cards.map((card) => local(2, '', { isDailyCard: true, pluginCards: [card] }))]);
      markShown(userId, new Date());
    };
    placeDaily.current();
  }, [update]);
  const setVisible = useCallback((now: boolean) => {
    visible.current = now;
    placeDaily.current();
  }, []);

  const enter = useCallback(async (user: User) => {
    const before = sent.current;
    void loadQuota();
    if (!busy.current) setError('');
    try {
      await loadLatest();
    } catch (e) {
      return setError((e as Error).message);
    }
    await greet(user, before);
    void fetchDailyCards(user.id); // 不等它：AI 新闻当天第一次生成可能要几十秒
  }, [loadLatest, loadQuota, greet, fetchDailyCards]);

  const open = useCallback((user: User) => {
    opening.current ??= enter(user).finally(() => { opening.current = null; });
    return opening.current;
  }, [enter]);

  // 返回是否真的补进了更早的消息
  const loadOlder = useCallback(async () => {
    const first = list.current.find((m) => !isLocal(m));
    if (!hasMore || !first || loading.current) return false;
    loading.current = true;
    try {
      const page = await api<Message[]>(`/chat/messages?limit=20&before_id=${first.id}`);
      // 等待期间列表因缺口整段换过：这一页接不上了
      if (list.current.find((m) => !isLocal(m))?.id !== first.id) return false;
      update([...page, ...list.current]);
      setHasMore(page.length >= 20);
      return page.length > 0;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      loading.current = false;
    }
  }, [hasMore, update]);

  const send = useCallback(async (content: string, context?: Context) => {
    if (busy.current) return;
    busy.current = true;
    const turn = ++sent.current;
    append(local(1, content));
    setStreaming(true);
    setPartial('');
    setError('');
    let text = '';
    let finished = false;
    let failed = false;
    let reset = false; // 秘书执行了清空测试数据
    try {
      const res = await authFetch('/chat/messages', { method: 'POST', body: JSON.stringify({ content, inputType: 1, context, entry: entryOf(context) }) });
      await readSse(res.body!, (e) => {
        if (e.type === 'text') { text += e.content; setPartial(text); setStatus(''); }
        else if (e.type === 'status') setStatus(e.message);
        else if (e.type === 'tool_result') reset ||= e.tool === 'reset_test_account';
        else if (e.type === 'done') finished = true;
        else if (e.type === 'error') {
          failed = true;
          if (e.code === 'insufficient_credits') setNoCredits(true);
          else setError(e.message ?? t('errorGeneric'));
        }
      });
      if (!finished && !failed) setError(t('errorNetwork'));
    } catch (e) {
      // 读流中断抛的是浏览器自带的英文错误
      if (!failed) setError(e instanceof ApiError ? e.message : t('errorNetwork'));
    }
    // 先把回复留在列表里，刷新历史失败也看得见
    if (finished && text) append(local(2, text));
    // 工具执行过数据就已经删了，回复没正常结束也一样
    if (reset) {
      // 清空前的记录和草稿整段丢掉，下面按服务端现有的重读
      resets.current++;
      loaded.current = false;
      update([]);
      setHasMore(false);
      draft[1]('');
      onReset();
    }
    busy.current = false;
    setStreaming(false);
    setPartial('');
    setStatus('');
    setReplies((n) => n + 1);
    void loadQuota();
    if (finished || reset) await loadLatest().catch((e: Error) => setError(e.message));
    if (turn !== sent.current) return; // 重读时又问了一句，等那一句
    ended.current = turn; // 重读完才算：只带卡片、没有文字的回答，这时才进列表
    placeDaily.current();
  }, [loadLatest, loadQuota, append, update, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  return { messages, hasMore, streaming, partial, status, error, noCredits, replies, draft, open, loadOlder, send, setVisible };
}

const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
export function ChatProvider({ children, onReset = noop }: { children: ReactNode; onReset?: () => void }) {
  return <ChatContext.Provider value={useChatState(onReset)}>{children}</ChatContext.Provider>;
}
// oxlint-disable-next-line react/only-export-components
export const useChat = () => useContext(ChatContext)!;
