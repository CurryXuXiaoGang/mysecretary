import { useEffect, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, ApiError, authFetch, sameUser } from '../api';
import { PluginBlock } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { useMounted } from '../useMounted';
import { BuilderInfo } from './draft';
import { Act, current, isDirty, issuesNow, packageOf, reduce, State } from './state';
import { dropDraft, keepDraft } from './tabDraft';

// 后端按草稿生成的「建好以后是这样」，按用户会遇到的场合排好
type Card = { title?: string; blocks: PluginBlock[] };
export type Scene =
  | { type: 'plan'; say: string; reply: string; card: Card; agree: string; done: string; task: { title: string; time: string } }
  | { type: 'chat'; say?: string; reply: string; card: Card; ai: boolean; alsoAsk?: string } | { type: 'daily'; card: Card; ai: boolean }
  | { type: 'remind'; schedule: string; text: string; answer?: string; reply?: string; card?: Card } | { type: 'page'; blocks: PluginBlock[] }
  | { type: 'organize'; say?: string; list: string; agree: string; done: string; card?: Card };
type Shown = { visit: number; scenes?: Scene[]; rejected?: { path: string; reason: string }[]; failure?: string };

// 写给 AI 的要求：每天现写的那张，或者「帮我写东西」的那项
const requestOf = (s: State) => {
  const { daily, dailyPrompt, abilities } = current(s).draft;
  return (daily === 'model' ? dailyPrompt : abilities.find((a) => a.action === 'ask_model')?.prompt ?? '').trim();
};
const reasons = (e: ApiError) => (e.issues ? { rejected: e.issues } : { failure: e.message });

export function useBuilder(userId: string, info: BuilderInfo, begin: State, base: string) {
  const [state, dispatch] = useReducer((s: State, act: Act) => reduce(s, act, info), begin);
  const [shown, setShown] = useState<Shown>({ visit: -1 });
  const [attempt, setAttempt] = useState(0);
  const [trying, setTrying] = useState<string[]>([]); // 正在给哪几个例子试写
  const { busy: saving, run, mine } = useAction();
  const done = useRef(false); // 已经存好、删掉了，或者说了不要：离开时不用再问
  const mounted = useMounted();
  const { visit, step } = state;

  const started = state.purpose !== null || state.pluginId !== null; // 还没选用途的不用留
  useEffect(() => { if (started && !done.current) keepDraft(userId, state, base); }, [started, userId, state, base]);
  const forget = () => {
    done.current = true;
    dropDraft(userId, state.pluginId);
  };

  // 进到要画样子的那一步就取。「每天看一眼」画的是打开之后的样子，取不到就不画，不挡着往下走
  useEffect(() => {
    if (step !== 'result' && step !== 'logDaily') return;
    let live = true;
    const glance = step === 'logDaily';
    api<{ scenes: Scene[] }>('/plugins/mine/preview', 'POST', packageOf(state, glance ? { daily: 'records_summary', remindOn: false } : {})).then(
      ({ scenes }) => { if (live) setShown({ visit, scenes }); },
      (e: ApiError) => { if (live && !glance) setShown({ visit, ...reasons(e) }); },
    );
    return () => { live = false; };
  }, [visit, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // 存好以后一直算正在保存，等页面离开，免得再点一次又建一个。没存上的原因在 rejected、failure 里
  const save = (onSaved: (id: string) => void, onFailed: () => void) => run(async (live) => {
    setShown((x) => ({ visit: x.visit, scenes: x.scenes }));
    const { pluginId } = state, body = packageOf(state);
    try {
      if (!(await sameUser(userId)) || !live()) return true; // 整页正在换掉
      const id = pluginId ?? (await api<{ id: string }>('/plugins/mine', 'POST', body)).id;
      if (pluginId) await api(`/plugins/mine/${encodeURIComponent(pluginId)}`, 'PUT', body);
      forget();
      if (live()) onSaved(id);
      return true;
    } catch (e) {
      if (!live()) return;
      setShown((x) => ({ ...x, ...reasons(e as ApiError) }));
      onFailed();
    }
  });

  const request = step === null ? '' : requestOf(state);
  const tryWrite = async () => {
    if (!mine()) return;
    const { exampleId } = state, daily = current(state).draft.daily === 'model', material = current(state).material.trim();
    setTrying((x) => [...x, exampleId]);
    const result = await sameUser(userId).then((same) => (same && mine() ? api<{ text: string }>('/plugins/mine/try', 'POST', { mode: daily ? 'daily' : 'write', prompt: request, ...(daily ? {} : { material }), language: state.lang }) : null))
      .then((r) => r && { text: r.text }, (e: Error) => ({ reason: e.message }));
    if (!mounted.current || !result) return;
    dispatch({ type: 'tried', exampleId, prompt: request, material, ...result });
    setTrying((x) => x.filter((id) => id !== exampleId));
  };

  // 让 AI 起草计划。换了一步、离开这一页就断开：后端停下，不扣点
  const [drafting, setDrafting] = useState<string[]>([]); // 正在给哪几个例子起草
  const stop = useRef(new AbortController());
  useEffect(() => {
    const leave = () => {
      stop.current.abort();
      stop.current = new AbortController();
      setDrafting([]);
    };
    // 去了别的网站：Chrome 会把这一页留着，请求不会自己断。这一下之后页面可能就没了，当场做完才来得及存草稿
    const hide = () => flushSync(leave);
    window.addEventListener('pagehide', hide);
    return () => { window.removeEventListener('pagehide', hide); leave(); };
  }, [visit]);
  const wish = step === 'planWish' ? current(state).material.trim() : '';
  const draftPlan = async () => {
    if (!mine()) return;
    const { exampleId } = state, { signal } = stop.current;
    setDrafting((x) => [...x, exampleId]);
    dispatch({ type: 'drafted', exampleId }); // 上一次没起草出来的原因不再显示
    const body = JSON.stringify({ wish, language: state.lang });
    const result = await sameUser(userId).then((same) => (same && mine() && !signal.aborted ? authFetch('/plugins/mine/plan-draft', { method: 'POST', body, signal }).then((r) => r.json()) : null))
      .then((plan) => plan && { plan }, async (e: ApiError) => {
        if (e.status) return { reason: e.message };
        // 没连上。Safari 一要离开就先掐掉请求，pagehide 却要等新网页有了回音才来，慢的差一两秒，这时还分不出是哪一种。
        // 先等一下，免得红字闪一下；等不到就照说，真走的时候再收回
        await new Promise((r) => setTimeout(r, 500));
        signal.addEventListener('abort', () => dispatch({ type: 'drafted', exampleId }));
        return { reason: e.message };
      });
    if (signal.aborted || !result) return; // 走开了：晚到的不用，也不说原因
    dispatch({ type: 'drafted', exampleId, ...result });
    setDrafting((x) => x.filter((id) => id !== exampleId));
  };

  const now = shown.visit === visit ? shown : { visit };
  return {
    info, state, dispatch, saving, save, forget, finished: () => done.current, request, tryWrite, ...now as Shown,
    reload: () => { setShown({ visit: -1 }); setAttempt((n) => n + 1); },
    trying: trying.includes(state.exampleId), canTry: request !== '' && request.length <= (info.limits.prompt ?? Infinity),
    draftPlan, drafting: drafting.includes(state.exampleId), canDraft: wish !== '' && wish.length <= (info.limits.planWish ?? Infinity),
    issues: issuesNow(state, info), dirty: isDirty(state),
  };
}
export type Builder = ReturnType<typeof useBuilder>;
