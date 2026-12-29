import { useCallback, useRef, useState } from 'react';
import { Message } from '../types';
import { isLocal } from './merge';

// 插件问的那句，哪几次点开的（visit）已经回过了。留在这个标签页里：离开再返回、刷新网页，都不再问
const KEY = 'askAnswered';
const kept = (): string[] => {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
// 第 i 句回好没有：后面那条是秘书的话。它后面几乎同一刻又是用户的话，那是插件又在问，不算
const replied = (list: Message[], i: number) => {
  const [reply, next] = i < 0 ? [] : list.slice(i + 1, i + 3);
  return reply?.role === 2 && !(next?.role === 1 && Date.parse(next.createdAt) - Date.parse(reply.createdAt) < 1000);
};

export function useAnswers() {
  const [answered, setAnswered] = useState(kept);
  const waiting = useRef<{ visit: string; id: string }[]>([]); // 不知道回好没有的：哪一次，和列表里的哪句回答
  const mark = useCallback((visit: string, yes: boolean) => {
    const change = (all: string[]) => [...all.filter((x) => x !== visit), ...(yes ? [visit] : [])];
    setAnswered(change);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(change(kept()).slice(-50)));
    } catch { /* 存不下：只是刷新以后会再问一遍 */ }
  }, []);
  // 一发出去就算回过。id 是列表里的那句回答
  const answering = useCallback((visit: string, id: string) => {
    waiting.current.push({ visit, id });
    mark(visit, true);
  }, [mark]);
  // 每次取回记录都看一眼：断在半路的（断了网、合上盖子），其实已经存好、也回好了，算回过。
  // replying：还有一句没说完。这时只跟着换编号，说完再定：先定了，说完又会改回去
  const recheck = useCallback((messages: Message[], matches: Map<string, string>, replying: boolean) => {
    waiting.current = waiting.current.map(({ visit, id }) => ({ visit, id: matches.get(id) ?? id }));
    if (replying) return;
    const saved = messages.filter((m) => !isLocal(m));
    const good = waiting.current.filter(({ id }) => replied(saved, saved.findIndex((m) => m.id === id))).map((x) => x.visit);
    waiting.current = waiting.current.filter((x) => !good.includes(x.visit));
    good.forEach((visit) => mark(visit, true));
  }, [mark]);
  // 说完了。没回成的再问一遍；断在半路的也再问，除非现在的记录里已经看得出回好了
  const settled = useCallback((visit: string, finished: boolean, failed: boolean, messages: Message[]) => {
    if (finished || failed) waiting.current.pop(); // 刚说完的就是最后那句，它有了结果，不用再看
    if (finished) return;
    mark(visit, false);
    recheck(messages, new Map(), false);
  }, [mark, recheck]);
  return { answered, answering, settled, recheck };
}
