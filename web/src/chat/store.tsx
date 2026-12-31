import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { api, ApiError, authFetch, testMode } from '../api';
import { hm, todayKey } from '../calendar/model';
import { t } from '../i18n';
import { markShown, shownToday } from '../plugins/daily';
import { PluginCardRecord } from '../plugins/types';
import { Context, Message, Question, Task, User } from '../types';
import { useMounted } from '../useMounted';
import { read } from '../voice/aloud';
import { useAnswers } from './answers';
import { Draft, NOTHING } from './draft';
import { dueGreeting } from './greeting';
import { isLocal, mergeLatest, replied } from './merge';
import { readSse } from './sse';

// 从哪个输入框发的，给使用统计用：带着日期、任务或月份的是内嵌框
const entryOf = (context?: Context) =>
  context?.type === 'calendar' ? 'calendar_inline' : context?.type === 'task' ? 'task_inline' : context?.type === 'review' ? 'review_inline' : 'chat';
const noop = () => {};
let seq = 0;
const local = (role: 1 | 2, content: string, extra: Partial<Message> = {}): Message =>
  ({ id: `local_${++seq}`, role, content, createdAt: new Date().toISOString(), ...extra });

function useChatState(reset: () => void) {
  const [onReset] = useState(() => reset); // 换账户时整个重建，一直是这个账户的
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false); // 正在第一次取记录，或者取更早的
  const [streaming, setStreaming] = useState(false);
  const [partial, setPartial] = useState('');
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<{ id: string; text: string } | null>(null); // 最近在这里说的那句为什么没得到回答，id 是哪一句
  const [loadError, setLoadError] = useState(''); // 记录为什么没取到，取到就清掉
  const [noCredits, setNoCredits] = useState(false);
  const { answered, answering, settled, recheck } = useAnswers();
  const [replies, setReplies] = useState(0); // 回复结束、人回来都加一：任务可能变了
  const draft = useState<Draft>(NOTHING); // 主页输入框：去别的页面再回来还在
  const list = useRef<Message[]>([]); // 与 messages 同步更新，异步回调里读到的总是最新的
  const loaded = useRef(false);
  const asked = useRef(0); // 第几次取最新记录
  const got = useRef(0); // 用上的是第几次的
  const mounted = useMounted();
  const busy = useRef(false);
  const behind = useRef(false); // 回复途中人回来过：回复结束后记录也要重取
  const sent = useRef(0);
  const older = useRef(false); // 正在取更早的
  const placeRef = useRef<{ id: string; offset: number } | null>(null); // 主页正翻到哪条、露出来多少；停在最新处是空的
  const opening = useRef<Promise<void> | null>(null);
  const said = useRef(''); // 最近在这里说的是哪一句，存进服务端以后换成服务端的编号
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
    const turn = ++asked.current;
    const late = () => got.current > turn; // 后发的已经取到了：先发的晚到，没取到、取到旧的都不算
    const page = await api<Message[]>('/chat/messages?limit=20').catch((e) => { if (late()) return []; throw e; });
    if (late()) return;
    got.current = turn;
    const initial = !loaded.current;
    const merged = mergeLatest(list.current, page, initial);
    loaded.current = true;
    const now = (id: string) => merged.matches.get(id) ?? id;
    said.current = now(said.current);
    setFailure((f) => f && { ...f, id: now(f.id) });
    update(merged.messages);
    recheck(merged.messages, merged.matches, busy.current);
    setLoadError('');
    if (merged.reset) setHasMore(page.length >= 20);
  }, [update, recheck]);
  // 那句有回答了：服务端存的记录里，紧跟在它后面的是秘书的话。在别处说的话、得到的回答都不算
  const lastAnswered = useCallback(() => {
    const saved = list.current.filter((m) => !isLocal(m));
    return replied(saved, saved.findIndex((m) => m.id === said.current));
  }, []);
  // 后来有了回答，没得到回答的原因就过时了
  const forgive = useCallback(() => { if (lastAnswered()) setFailure(null); }, [lastAnswered]);
  const loadQuota = useCallback(
    () => api<{ balance: number }>('/billing/quota').then((q) => setNoCredits(q.balance <= 0), () => {}), []);

  const greet = useCallback(async (user: User, before: number) => {
    // 用户已经开口了就不再问候
    // 账户已经换掉时也停下：这份问候不会显示，不能占掉它当天的记录
    const talking = () => !mounted.current || busy.current || sent.current !== before;
    if (talking()) return;
    const now = new Date();
    const due = dueGreeting(now, user, user.id);
    if (!due) return;
    let text = t(due.kind === 'evening' ? 'greetEvening' : 'greetProgress');
    if (due.kind === 'morning') {
      const tasks = await api<{ tasks: Task[] }>('/tasks/today').then((r) => r.tasks, () => null);
      // 没取到、用户先开了口、别的标签页说过了：没说成，不算说过
      if (!tasks || talking() || localStorage.getItem(due.keys[0])) return;
      const titles = tasks.slice(0, 3).map((x) => `• ${x.title}${x.startTime ? t('greetAt', { time: hm(x.startTime) }) : ''}`).join('\n');
      const more = tasks.length > 3 ? `\n${t('greetTotal', { count: tasks.length })}` : '';
      text = tasks.length ? t('greetMorning', { titles, more }) : t('greetEmpty');
    }
    due.keys.forEach((key) => localStorage.setItem(key, '1'));
    append(local(2, text, { isProactiveGreeting: true }));
  }, [append, mounted]);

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

  // user 只有主页给：别的页面不问候，也不出每日卡片
  const enter = useCallback(async (user?: User) => {
    const before = sent.current;
    void loadQuota();
    if (!busy.current) setFailure(null);
    try {
      if (!loaded.current) setLoading(true);
      await loadLatest();
    } catch (e) {
      return setLoadError((e as Error).message);
    } finally {
      if (!older.current) setLoading(false); // 更早的还在路上，提示留着
    }
    if (!user) return;
    await greet(user, before);
    void fetchDailyCards(user.id); // 不等它：AI 新闻当天第一次生成可能要几十秒
  }, [loadLatest, loadQuota, greet, fetchDailyCards]);

  const open = useCallback((user: User) => {
    opening.current ??= enter(user).finally(() => { opening.current = null; });
    return opening.current;
  }, [enter]);
  const loadHistory = useCallback(() => opening.current ?? enter(), [enter]); // 主页正在取的，跟着用

  // 人回来了：记录、点数，和跟着 replies 走的任务都重取一次；没取到就还用旧的，不提示。
  // 主页给了 user，再看一遍该不该问候、出每日卡片。正在回复时不取，回复结束再说
  const refresh = useCallback((user?: User) => {
    if (!mounted.current) return; // 账户换掉了：让秘书写建议、还没写完就切走的，写完才走到这里
    if (busy.current) {
      behind.current = true;
      return;
    }
    setReplies((n) => n + 1);
    void loadQuota();
    const before = sent.current;
    const latest = loadLatest().then(() => { forgive(); return true; }, () => false);
    if (!user) return;
    // 主页还没打开完的，它自己会问候
    opening.current ??= latest.then(async (ok) => {
      if (!ok) return;
      await greet(user, before);
      void fetchDailyCards(user.id);
    }).finally(() => { opening.current = null; });
  }, [loadLatest, loadQuota, forgive, greet, fetchDailyCards, mounted]);

  // 返回是否真的补进了更早的消息
  const loadOlder = useCallback(async () => {
    const first = list.current.find((m) => !isLocal(m));
    if (!hasMore || !first || older.current) return false;
    older.current = true;
    setLoading(true);
    try {
      const page = await api<Message[]>(`/chat/messages?limit=20&before_id=${first.id}`);
      // 等待期间列表因缺口整段换过：这一页接不上了
      if (list.current.find((m) => !isLocal(m))?.id !== first.id) return false;
      update([...page, ...list.current]);
      setHasMore(page.length >= 20);
      setLoadError('');
      return page.length > 0;
    } catch (e) {
      setLoadError((e as Error).message);
      return false;
    } finally {
      older.current = false;
      setLoading(false);
    }
  }, [hasMore, update]);

  // question：这句是在回答插件问的那句，把它也放进列表，服务端也是先存它、再存这句。entry：在哪个框里说的，只用于使用统计
  const send = useCallback(async (content: string, context?: Context, spoken = false, question?: Question, entry = entryOf(context)) => {
    if (busy.current) return;
    busy.current = true;
    const turn = ++sent.current;
    const mine = local(1, content);
    if (question) {
      context = { type: 'plugin', pluginId: question.pluginId };
      answering(question.visit, mine.id);
      append(local(2, question.text, { isAsked: true }));
    }
    append(mine);
    said.current = mine.id;
    placeRef.current = null; // 在日历、任务详情里又说了一句：回到聊天看刚说的，不停在以前翻到的那条
    setStreaming(true);
    setPartial('');
    setFailure(null);
    setLoadError('');
    const fail = (why: string) => setFailure({ id: said.current, text: why });
    let text = '';
    let finished = false;
    let failed = false;
    let reset = false; // 秘书执行了清空测试数据
    try {
      const res = await authFetch('/chat/messages', { method: 'POST', body: JSON.stringify({ content, inputType: spoken ? 2 : 1, context, entry }) });
      await readSse(res.body!, (e) => {
        if (e.type === 'text') { text += e.content; setPartial(text); setStatus(''); }
        else if (e.type === 'status') setStatus(e.message);
        else if (e.type === 'tool_result') reset ||= e.tool === 'reset_test_account';
        else if (e.type === 'done') finished = true;
        else if (e.type === 'error') {
          failed = true;
          if (e.code === 'insufficient_credits') setNoCredits(true);
          else fail(e.message ?? t('errorGeneric'));
        }
      });
      if (!finished && !failed && !lastAnswered()) fail(t('errorNetwork')); // 断了，但回答已经看得见的不算
    } catch (e) {
      // 读流中断抛的是浏览器自带的英文错误
      if (!failed && !lastAnswered()) fail(e instanceof ApiError ? e.message : t('errorNetwork'));
    }
    if (question) settled(question.visit, finished, failed, list.current);
    else recheck(list.current, new Map(), false); // 回的时候取到过记录，那时没下结论
    // 先把回复留在列表里，刷新历史失败也看得见
    if (finished && text) {
      if (!lastAnswered()) append(local(2, text, { createdAt: mine.createdAt })); // 可能过了很久才读到，按问的那一刻算，才认得出服务端存的
      if (mounted.current && visible.current) void read(text);
    }
    // 工具执行过数据就已经删了，回复没正常结束也一样
    if (reset) {
      // 清空前的记录和草稿整段丢掉，下面按服务端现有的重读
      resets.current++;
      got.current = ++asked.current; // 清空以前就去取的，晚到了也不用
      loaded.current = false;
      update([]);
      setHasMore(false);
      draft[1](NOTHING);
      onReset();
    }
    if (!mounted.current) return; // 账户换掉了：别再替原来的聊天去取新账户的
    busy.current = false;
    setStreaming(false);
    setPartial('');
    setStatus('');
    setReplies((n) => n + 1);
    void loadQuota();
    if (finished || reset || behind.current) {
      const back = behind.current && !reset;
      behind.current = false;
      await loadLatest().then(() => { if (back) forgive(); }, (e: Error) => setLoadError(e.message));
    }
    if (turn !== sent.current) return; // 重读时又问了一句，等那一句
    ended.current = turn; // 重读完才算：只带卡片、没有文字的回答，这时才进列表
    placeDaily.current();
  }, [loadLatest, loadQuota, forgive, lastAnswered, append, update, answering, settled, recheck, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  return { messages, hasMore, loading, placeRef, streaming, partial, status, failure, loadError, error: failure?.text || loadError, noCredits, replies, answered, draft, open, loadHistory, loadQuota, refresh, loadOlder, send, setVisible };
}

const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
export function ChatProvider({ children, onReset = noop }: { children: ReactNode; onReset?: () => void }) {
  return <ChatContext.Provider value={useChatState(onReset)}>{children}</ChatContext.Provider>;
}
// oxlint-disable-next-line react/only-export-components
export const useChat = () => useContext(ChatContext)!;
