import { Message } from '../types';

export const isLocal = (m: Message) => m.id.startsWith('local_');

// 把最新一页并进现有列表：保留已加载的更早消息和还没进服务端记录的本地消息（问候、发送失败的问题）。
// initial：此前还没读到过历史。gap：两边接不上，旧的整段丢掉，免得中间缺消息
export function mergeLatest(prev: Message[], page: Message[], initial: boolean) {
  const server = prev.filter((m) => !isLocal(m));
  const inPage = new Set(page.map((m) => m.id));
  const gap = server.length > 0 && page.length >= 20 && !server.some((m) => inPage.has(m.id));
  const byId = new Map([...(gap ? [] : server), ...page].map((m) => [m.id, m]));
  const merged = [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // 本页里新出现的记录，每条最多顶替一条同内容的本地消息
  const seen = new Set(server.map((m) => m.id));
  const fresh = page.filter((m) => !seen.has(m.id));
  let anchor: string | undefined; // 本地消息前面最近的那条服务端消息
  const after = new Map<string | undefined, Message[]>();
  const before = new Map<string, Message[]>();
  for (const m of prev) {
    if (!isLocal(m)) { anchor = m.id; continue; }
    const same = m.isProactiveGreeting ? -1 : fresh.findIndex((f) => f.role === m.role && f.content === m.content);
    if (same >= 0) {
      const [match] = fresh.splice(same, 1);
      // 首次读取时，排在这条之前的无锚点消息要留在它前面
      const earlier = initial && anchor === undefined ? after.get(undefined) : undefined;
      if (earlier) { before.set(match.id, earlier); after.delete(undefined); }
    } else after.set(anchor, [...(after.get(anchor) ?? []), m]);
  }

  // 没有锚点的：历史原本为空就排最前；首次读取还没回来就发出的排最后
  const messages = [
    ...(initial ? [] : after.get(undefined) ?? []),
    ...merged.flatMap((m) => [...(before.get(m.id) ?? []), m, ...(after.get(m.id) ?? [])]),
    ...(initial ? after.get(undefined) ?? [] : []),
  ];
  // 锚点随缺口丢掉的本地消息放到最前
  const lost = [...after].filter(([id]) => id !== undefined && !byId.has(id)).flatMap(([, list]) => list);
  return { messages: [...lost, ...messages], gap };
}
