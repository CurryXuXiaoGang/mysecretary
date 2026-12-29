import { Message } from '../types';

const CLOCK_SKEW = 5 * 60_000;

export const isLocal = (m: Message) => m.id.startsWith('local_');
// 第 i 句回好没有：后面那条是秘书的话。它后面几乎同一刻又是用户的话，那是插件又在问，不算
export const replied = (list: Message[], i: number) => {
  const [reply, next] = i < 0 ? [] : list.slice(i + 1, i + 3);
  return reply?.role === 2 && !(next?.role === 1 && Date.parse(next.createdAt) - Date.parse(reply.createdAt) < 1000);
};

// 把最新一页并进现有列表：保留已加载的更早消息和还没进服务端记录的本地消息（问候、每日卡片、发送失败的问题）。
// initial：此前还没读到过历史。gap：两边接不上，旧的整段丢掉，免得中间缺消息。
// whole：不满一页就是全部，本页没有的是在别处清掉的（测试账户在手机上清空，或者每天自动清空）
export function mergeLatest(prev: Message[], page: Message[], initial: boolean) {
  const server = prev.filter((m) => !isLocal(m));
  const inPage = new Set(page.map((m) => m.id));
  const whole = page.length < 20;
  const gap = server.length > 0 && !whole && !server.some((m) => inPage.has(m.id));
  const byId = new Map([...(gap || whole ? [] : server), ...page].map((m) => [m.id, m]));
  const merged = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // 本页里新出现的记录，每条最多顶替一条同内容的本地消息。从最新的本地消息认起：
  // 同样的话失败后重发，存进服务端的是后一次。比本地消息早的记录不算（容许两边时钟有偏差）
  const seen = new Set(server.map((m) => m.id));
  const fresh = page.filter((m) => !seen.has(m.id));
  const matches = new Map<string, string>(); // 本地 id -> 顶替它的服务端 id
  for (const m of prev.filter((x) => isLocal(x) && !x.isProactiveGreeting && !x.isDailyCard && !x.isAsked).reverse()) {
    const earliest = Date.parse(m.createdAt) - CLOCK_SKEW;
    const i = fresh.findLastIndex((f) => f.role === m.role && f.content === m.content && Date.parse(f.createdAt) >= earliest);
    if (i >= 0) matches.set(m.id, fresh.splice(i, 1)[0].id);
  }
  // 插件问的那句跟着下面的回答走，不按内容认：回答存好了，就换成服务端存在它前面的那条；没存好的，两句都留着
  prev.forEach((m, i) => {
    const answer = m.isAsked && matches.get(prev[i + 1].id);
    if (answer) matches.set(m.id, (merged[merged.findIndex((x) => x.id === answer) - 1] ?? merged[0]).id);
  });

  // 紧跟在这个问题后面的回答；不是问题、还没有回答时就是它自己
  const answerTo = (id?: string) => {
    const i = merged.findIndex((m) => m.id === id);
    return merged[i]?.role === 1 && replied(merged, i) ? merged[i + 1].id : id;
  };
  let anchor: string | undefined; // 本地消息前面最近的那条服务端消息
  const after = new Map<string | undefined, Message[]>();
  const before = new Map<string, Message[]>();
  for (const m of prev) {
    if (!isLocal(m)) { anchor = m.id; continue; }
    if (m.isDailyCard) anchor = answerTo(anchor); // 断线、回复中刷新时，回答比卡片晚到：卡片让到它后面
    const match = matches.get(m.id);
    if (match === undefined) {
      after.set(anchor, [...(after.get(anchor) ?? []), m]);
      continue;
    }
    // 首次读取时，排在这条之前的无锚点消息要留在它前面
    const earlier = initial && anchor === undefined ? after.get(undefined) : undefined;
    if (earlier) { before.set(match, earlier); after.delete(undefined); }
    anchor = match; // 之后的本地消息排在它后面
  }

  // 没有锚点的：历史原本为空就排最前；首次读取还没回来就发出的排最后
  const messages = [
    ...(initial ? [] : after.get(undefined) ?? []),
    ...merged.flatMap((m) => [...(before.get(m.id) ?? []), m, ...(after.get(m.id) ?? [])]),
    ...(initial ? after.get(undefined) ?? [] : []),
  ];
  // 锚点随缺口丢掉的本地消息放到最前
  const lost = [...after].filter(([id]) => id !== undefined && !byId.has(id)).flatMap(([, list]) => list);
  // reset：原有的服务端消息没保留（或本来就没有），还有没有更早的要按这一页重新判断
  return { messages: [...lost, ...messages], matches, reset: gap || whole || server.length === 0 };
}
