import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { BuilderInfo, readDraft, readInfo } from '../builder/draft';
import { footerLines } from '../builder/problems';
import { atEntry, current, editing, progressOf, startNew, State } from '../builder/state';
import { StepView } from '../builder/steps';
import { dropDraft, keptDraft } from '../builder/tabDraft';
import { Builder, useBuilder } from '../builder/useBuilder';
import { useLoad } from '../calendar/useLoad';
import { useChanged } from '../comeback';
import { Dialog } from '../Dialog';
import { t, useLang } from '../i18n';
import { setLeaveGuard } from '../nav/leaveGuard';
import { toTop } from '../nav/toTop';
import { onTap } from '../onTap';
import { PluginSummary } from '../plugins/types';
import { useAction } from '../plugins/useAction';
import { PageHeader } from './PageHeader';
import { RemotePlugin } from './RemotePlugin';

// 新建、编辑自己的插件
type Stored = { package: unknown; needsFix: boolean; hasRecords: boolean };

// 读不出来的插件，改不好就在这里删掉
function RemoveBroken({ id, reminds, planned, onRemoved }: { id: string; reminds: boolean; planned: boolean; onRemoved: () => void }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const remove = () => run(async (live) => {
    await api(`/plugins/mine/${encodeURIComponent(id)}`, 'DELETE');
    if (live()) onRemoved();
    return true;
  });
  return (
    <>
      <button type="button" className="error" onClick={() => setAsking(true)}>{t('remove')}</button>
      {asking && (
        <Dialog title={t('remove')} onClose={() => setAsking(false)}>
          <p>{t('pluginDeleteConfirm')}</p>
          {planned && <p>{t('pluginDeletePlanNote')}</p>}
          {reminds && <p className="weak">{t('pluginStopsLater')}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" onClick={() => setAsking(false)} autoFocus>{t('cancel')}</button>
            <button type="button" className="error" disabled={busy} onClick={() => void remove()}>{t('remove')}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// 还差什么写在按钮上面
function Footer({ b, onSave }: { b: Builder; onSave: () => void }) {
  const { state, dispatch, issues, saving } = b, { step } = state;
  const bar = useRef<HTMLDivElement>(null);
  // 有多高，光标移到的框就让开多少（theme.css）：字大、还差好几样时会高出很多。变了才写，不然每打一个字整页都要重算样式
  useLayoutEffect(() => {
    const { style } = document.documentElement, foot = `${bar.current!.offsetHeight}px`;
    if (style.getPropertyValue('--foot') !== foot) style.setProperty('--foot', foot);
  });
  useLayoutEffect(() => () => { document.documentElement.style.removeProperty('--foot'); }, []);
  return (
    <div className="stepfoot" ref={bar}>
      {!b.drafting && footerLines(issues).map((line) => <div key={line} className="error small">{line}</div>)}
      <div className="row">
        {step !== 'more' && !atEntry(state) &&
          <button type="button" className="outlined" disabled={saving} onClick={onTap(() => dispatch({ type: 'back' }))}>{t('pluginBuilderPrev')}</button>}
        {step === 'result'
          ? <button type="button" className="primary" disabled={!b.scenes || saving} onClick={onTap(onSave)}>{t(saving ? 'pluginBuilderSaving' : 'pluginBuilderSave')}</button>
          : <button type="button" className="primary" disabled={issues.length > 0} onClick={onTap(() => dispatch({ type: 'next' }))}>{t(step === 'more' ? 'pluginBuilderDone' : 'pluginBuilderNext')}</button>}
      </div>
    </div>
  );
}

function Frame({ id, tail, children }: { id: string | null; tail?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <PageHeader title={t(id === null ? 'pluginBuilderTitleNew' : 'pluginBuilderTitleEdit')} parent="pluginsTitle" fallback="/plugins">{tail}</PageHeader>
      <div className="plugins">{children}</div>
    </div>
  );
}

// begin、base 只看第一次的；info 会跟着界面语言换，已经在填的不受影响
type FormProps = { userId: string; info: BuilderInfo; begin: State; base: string; needsFix: boolean; full: boolean };
function Form({ userId, info, begin, base, needsFix, full }: FormProps) {
  const b = useBuilder(userId, info, begin, base);
  const { state, dispatch, saving } = b, { step, pluginId } = state;
  const navigate = useNavigate();
  const { key, pathname, state: from } = useLocation(); // from：列表是从哪个入口进来的，带回去
  const box = useRef<HTMLDivElement>(null);
  // 滚页头，不滚整页：测试账户里整页自己是滚动的那一层。不能把返回值给 effect：新版 Chrome 里是 Promise
  const top = () => toTop(box.current);
  const entry = atEntry(state), progress = progressOf(state);

  // 浏览器的后退等于「上一步」，在开头那一步才离开；改过、没保存的，离开前先问。正在保存时哪也不去。
  // 换了账户、整页要换掉的那次跳转不拦。别的 PUSH 是点了导航栏、提醒的通知、「去设置」：先问
  const [asking, setAsking] = useState(false); // 正在问要不要离开
  const blocker = useBlocker(({ nextLocation, historyAction }) => {
    if (b.finished() || nextLocation.pathname === pathname || nextLocation.state?.switched) return false;
    if (saving) return true;
    if (asking && historyAction === 'POP') { setAsking(false); return true; } // 正在问的时候又按了后退：当作留下
    if (historyAction === 'POP' && !entry) { dispatch({ type: 'back' }); return true; }
    setAsking(b.dirty);
    if (!b.dirty) b.forget(); // 什么都没改就走：不留着，再来从头开始
    return b.dirty;
  });
  const { state: blocked, reset } = blocker;
  useLayoutEffect(() => { if (blocked === 'blocked' && !asking) reset!(); }, [blocked, asking, reset]);
  // 导航栏里去别的网站的链接，路由拦不住：一样的问法
  const [away, setAway] = useState<{ go: () => void } | null>(null);
  useEffect(() => setLeaveGuard((go) => {
    if (b.finished()) return false;
    if (saving) return true;
    if (!b.dirty) {
      b.forget();
      return false;
    }
    setAway({ go });
    return true;
  }));
  const stay = () => {
    setAsking(false);
    setAway(null);
  };
  const leave = () => {
    b.forget();
    if (!away) return blocker.proceed?.();
    setAway(null);
    away.go();
  };

  // 每换一步都从最上面看起。等 AI 写好、自己换过来的，给读屏念一声；原来按的按钮没了，光标放到标题上，不掉到页面开头
  const waiting = useRef(false);
  const [written, setWritten] = useState(false);
  useLayoutEffect(() => {
    top();
    const came = waiting.current && !b.drafting && step === 'planStages'; // 重新起草没等写完就点了「下一步」的，看的还是原来那份
    setWritten(came);
    if (!came || document.activeElement !== document.body) return;
    const heading = box.current!.querySelector('h2')!;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [state.visit]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { waiting.current = b.drafting; });

  const detail = (id: string) => `/plugins/${encodeURIComponent(id)}`;
  const back = () => {
    if (saving) return;
    if (!entry) return dispatch({ type: 'back' });
    if (key !== 'default') navigate(-1);
    else navigate(pluginId && !needsFix ? detail(pluginId) : '/plugins', { replace: true }); // 读不出来的插件没有详情页
  };
  const save = () => void b.save((id) => {
    // 编辑是从详情页或列表进来的，回去；没有上一页、或者是新建的，换成它的详情页，后退不会回到填好的表单
    if (pluginId && key !== 'default') navigate(-1);
    else navigate(detail(id), { replace: true, state: from });
  }, top); // 没存上：原因写在最上面
  const removed = () => {
    b.forget();
    navigate('/plugins', { replace: true, state: from });
  };
  // 建满了一进来就说，免得填完了才知道存不了；已经在填的不打断
  if (full && pluginId === null && state.purpose === null) return <Frame id={null}><p>{t('pluginBuilderFull', { max: info.limits.plugins })}</p></Frame>;
  const title = step === null ? t('pluginBuilderTitleNew') : step === 'result' ? t('pluginBuilderResultTitle') : step === 'more' ? t('pluginBuilderMore')
    : step === 'planStages' ? t('pluginBuilderPlanLook') : state.purpose!.title;
  return (
    <div className="page builderpage" ref={box}>
      {/* 过了开头那一步，返回是「上一步」，不写栏目名 */}
      <PageHeader title={title} parent={entry ? 'pluginsTitle' : undefined} onBack={back}>
        <span className="weak">{step === null ? t('pluginBuilderFirstStep') : progress?.join('/')}</span>
        {needsFix && pluginId && <RemoveBroken id={pluginId} reminds={state.reminded} planned={state.planned} onRemoved={removed} />}
      </PageHeader>
      <div className="unseen" role="status">{b.drafting ? t('pluginBuilderPlanDrafting') : written && t('pluginBuilderPlanLook')}</div>
      <div className="steps" aria-hidden><i style={{ width: `${step === null ? 8 : progress ? (progress[0] / progress[1]) * 100 : 100}%` }} /></div>
      {/* 换一步就重新画：展开过的收起来 */}
      <div className="builder" key={state.visit}>
        <StepView b={b} />
        {state.step === null && b.info.canRemote && <Link className="card row" to="/plugins/new?remote=1" state={from}><span className="grow">{t('remoteEntry')}<span className="intro">{t('remoteEntryHint')}</span></span><span className="weak" aria-hidden>›</span></Link>}
      </div>
      {step !== null && <Footer b={b} onSave={save} />}
      {(asking || away) && (
        <Dialog title={t('leaveTitle')} onClose={stay}>
          <p>{t('leaveBody')}</p>
          <div className="actions">
            <button type="button" onClick={stay} autoFocus>{t('leaveStay')}</button>
            <button type="button" className="error" onClick={leave}>{t('leaveGo')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Load({ userId, id }: { userId: string; id: string | null }) {
  const lang = useLang();
  const info = useLoad<unknown>('/plugins/builder');
  const stored = useLoad<Stored>(id === null ? null : `/plugins/mine/${encodeURIComponent(id)}`);
  const all = useLoad<PluginSummary[]>(id === null ? '/plugins' : null);
  const navigate = useNavigate();
  const { state: from } = useLocation();
  useChanged(lang, info.reload); // 换了界面语言，用途和例子的文字重新取；取到的那一刻是什么语言，就是什么语言的
  const [known, setKnown] = useState<{ json: unknown; read: BuilderInfo }>();
  if (info.data !== undefined && info.data !== known?.json) setKnown({ json: info.data, read: readInfo(info.data, lang) });
  const read = known?.read;
  const [begun, setBegun] = useState<{ begin: State; base: string }>();
  if (!begun && read?.canCreate && (id === null || stored.data)) {
    const base = id === null ? '' : JSON.stringify(stored.data!.package), kept = keptDraft(userId, id, base);
    // 读不出来的旧插件，后端认不出原来有哪几项，不锁；这里也不锁，才改得好
    const fresh = id === null ? startNew(lang) : editing(id, stored.data!.package, stored.data!.hasRecords && !stored.data!.needsFix, lang, read);
    // 接着填的，锁哪几项按现在的：可能刚在手机上记了第一条。记过的那几项已经被删掉、改了类型的，改不回去也存不上，用现在的内容
    const stuck = kept && fresh.recorded.some((r) => current(kept).draft.fields.find((f) => f.key === r.key)?.type !== r.type);
    setBegun({ begin: kept && !stuck ? { ...kept, recorded: fresh.recorded } : fresh, base });
  }
  if (read && begun) {
    const mine = all.data?.filter((p) => p.mine).length ?? 0;
    return <Form userId={userId} info={read} {...begun} needsFix={stored.data?.needsFix ?? false} full={mine >= (read.limits.plugins ?? Infinity)} />;
  }
  const removed = () => {
    dropDraft(userId, id);
    navigate('/plugins', { replace: true, state: from });
  };
  // 读不出来的，不能新建的人也能删；取不到这个插件的，也可能是内容坏了
  const broken = stored.data?.needsFix || (stored.error !== undefined && stored.status !== 404), had = stored.data && readDraft(stored.data.package);
  const tail = id !== null && broken && <RemoveBroken id={id} reminds={had?.remindOn ?? false} planned={!!had?.plan} onRemoved={removed} />;
  if (read && !read.canCreate) return <Frame id={id} tail={tail}><p>{t('pluginBuilderCantCreate')}</p></Frame>;
  const failed = [info, stored].find((x) => x.error);
  if (!failed) return <Frame id={id}><p className="weak">{t('loading')}</p></Frame>;
  return <Frame id={id} tail={tail}><p className="error">{failed.error} <button onClick={() => void failed.reload()}>{t('retry')}</button></p></Frame>;
}

export function PluginBuilder({ userId }: { userId: string }) {
  const { id = null } = useParams();
  const [search] = useSearchParams();
  // 接外部服务用同一个地址带 ?remote=1
  if (id === null && search.has('remote')) return <RemotePlugin />;
  return <Load key={`${id}:${userId}`} userId={userId} id={id} />;
}
