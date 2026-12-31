import { MouseEvent, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Key, t } from '../i18n';
import { onTap } from '../onTap';
import { Basics, WithExamples } from './basics';
import { Input, Label, Note, Remove } from './controls';
import { blankPractice, blankStage, Plan, PlanStage, Practice } from './draft';
import { byKey, editDraft, issueAt, useFocusNew } from './edit';
import { addPlan, planWeeks } from './flow';
import { issueText } from './problems';
import { current } from './state';
import { Builder } from './useBuilder';

// 按周练习：写一句想练什么、一段一段地改计划；「更多设置」里也能加一份
type P = { b: Builder };

// 第 2 步。写好了自动进第 3 步；已经有一份的只能重新起草，要改就去第 3 步
export function PlanWish({ b }: P) {
  const { draft, material, draftError } = current(b.state), max = b.info.limits.planWish;
  return (
    <>
      <h3>{t('pluginBuilderPlanTitle')}</h3>
      <WithExamples b={b}>
        <Input name={t('pluginBuilderPlanTitle')} note={t('pluginBuilderPlanHint')} value={material} rows={3} onChange={(text) => b.dispatch({ type: 'material', text })}
          issue={material.trim() && !b.canDraft ? { path: 'wish', problem: 'tooLong', missing: false, max } : undefined} />
        {draftError && <span className="error small" role="alert">{draftError}</span>}
        <button type="button" className="outlined" disabled={b.drafting || !b.canDraft} onClick={onTap(() => void b.draftPlan())}>
          {t(b.drafting ? 'pluginBuilderPlanDrafting' : draft.plan ? 'pluginBuilderPlanRedraft' : 'pluginBuilderPlanDraft')}
        </button>
        {!draft.plan && <button type="button" className="link add" disabled={b.drafting} onClick={onTap(() => b.dispatch({ type: 'ownPlan' }))}>{t('pluginBuilderPlanOwn')}</button>}
      </WithExamples>
    </>
  );
}

// 第 3 步
export const PlanStages = ({ b }: P) => <><EditNote b={b} /><Basics b={b} /><PlanFields b={b} /></>;

// 「更多设置」里的：加一份、改、不要
export function MorePlan({ b }: P) {
  const { removed, lang } = b.state, { plan } = current(b.state).draft;
  // 双击只算一次，免得第二下落在刚换出来的按钮上。用键盘的，光标还在这一块里
  const swap = (e: MouseEvent, change: () => void) => {
    if (e.detail > 1) return;
    const part = e.currentTarget.parentElement!;
    flushSync(change);
    if (byKey(e)) part.querySelector<HTMLElement>('button:enabled, input')!.focus();
  };
  if (!plan) {
    return <button type="button" className="link add" onClick={(e) => swap(e, () => b.dispatch({ type: 'edit', change: (d) => (removed ? { ...d, plan: removed } : addPlan(d, lang)) }))}>{t('pluginBuilderPlanAdd')}</button>;
  }
  return (
    <>
      <EditNote b={b} />
      <PlanFields b={b} />
      <button type="button" className="link error" onClick={(e) => swap(e, () => editDraft(b, { plan: null }))}>{t('pluginBuilderPlanRemove')}</button>
    </>
  );
}

// 编辑原来就有计划的：写明排好的练习不变
const EditNote = ({ b }: P) => b.state.planned && <Note>{t('pluginBuilderPlanEditNote', { name: current(b.state).draft.name.trim() })}</Note>;

const editPlan = (b: Builder, change: Partial<Plan>) => editDraft(b, { plan: { ...current(b.state).draft.plan!, ...change } });

function PlanFields({ b }: P) {
  const { draft, byAi } = current(b.state), { stages, start } = draft.plan!, max = b.info.limits.planStages ?? Infinity;
  const box = useFocusNew(stages.map((s) => s.id));
  return (
    <>
      <div className="col" ref={box}>
        {stages.map((s, i) => <StageCard key={s.id} b={b} stage={s} index={i} from={planWeeks(stages.slice(0, i)) + 1} />)}
        {stages.length < max && <button type="button" className="link add" onClick={() => editPlan(b, { stages: [...stages, blankStage()] })}>{t('pluginBuilderPlanAddStage', { max })}</button>}
      </div>
      <Note>{t(byAi ? 'pluginBuilderPlanDraftNote' : 'pluginBuilderPlanOwnNote')}</Note>
      <Input label={t('pluginBuilderPlanStart')} value={start} issue={issueAt(b, 'plan.start')} onChange={(v) => editPlan(b, { start: v })} />
    </>
  );
}

// 一段一张卡，点开在原处改。有不对的一来就展开着，改好了也不自己收起，免得正打着字框没了
function StageCard({ b, stage, index, from }: P & { stage: PlanStage; index: number; from: number }) {
  const path = `plan.stages.${index}`, { limits } = b.info, { stages } = current(b.state).draft.plan!, inLang = b.state.lang === 'zh' ? 'Zh' : 'En';
  const bad = b.issues.some((i) => i.path.startsWith(`${path}.`));
  const [open, setOpen] = useState(bad);
  const card = useRef<HTMLDivElement & HTMLButtonElement>(null);
  const toggle = (e: MouseEvent) => {
    if (e.detail > 1) return; // 双击只算一次
    flushSync(() => setOpen(!open));
    if (byKey(e)) (card.current!.querySelector('input') ?? card.current!).focus(); // 展开了到第一个框，收起了还在这张卡上
  };
  const weeks = stage.weeks === 1 ? t('pluginBuilderPlanWeek', { from }) : t('pluginBuilderPlanWeeks', { from, to: from + stage.weeks - 1 });
  if (!open) {
    return (
      <button type="button" className="card stage" aria-expanded={false} ref={card} onClick={toggle}>
        <b>{weeks} · {stage.name}</b>
        {stage.practices.map((p) => <small key={p.id}>{t('pluginBuilderPlanPractice', { title: p.title, times: p.timesPerWeek, minutes: p.minutes })}</small>)}
        <small>{t('pluginBuilderPlanGoal', { text: stage.outcome })}</small>
      </button>
    );
  }
  const edit = (change: Partial<PlanStage>) => editPlan(b, { stages: stages.map((s) => (s.id === stage.id ? { ...s, ...change } : s)) });
  return (
    <div className="card col" ref={card}>
      <div className="row between"><b>{weeks}</b><button type="button" className="link" disabled={bad} aria-expanded onClick={toggle}>{t('pluginBuilderCollapse')}</button></div>
      <div className="two">
        <Input label={t('pluginBuilderPlanStageName')} value={stage.name} issue={issueAt(b, `${path}.name`)} onChange={(name) => edit({ name })} />
        <Count label={t('pluginBuilderPlanStageWeeks')} text="pluginBuilderPlanWeekCount" value={stage.weeks} to={limits.planStageWeeks} onChange={(n) => edit({ weeks: n })} />
      </div>
      <Practices b={b} path={path} practices={stage.practices} onChange={(practices) => edit({ practices })} />
      <Input label={t('pluginBuilderPlanOutcome')} value={stage.outcome} max={limits[`planOutcome${inLang}`]} issue={issueAt(b, `${path}.outcome`)} onChange={(outcome) => edit({ outcome })} />
      {stages.length > 1 && <Remove text={t('pluginBuilderPlanRemoveStage')} onClick={() => editPlan(b, { stages: stages.filter((s) => s.id !== stage.id) })} />}
    </div>
  );
}

function Practices({ b, path, practices, onChange }: P & { path: string; practices: Practice[]; onChange: (practices: Practice[]) => void }) {
  const { limits } = b.info, max = limits.planPractices ?? Infinity, inLang = b.state.lang === 'zh' ? 'Zh' : 'En', tooOften = issueAt(b, `${path}.practices`), wrong = useId();
  const box = useFocusNew(practices.map((p) => p.id));
  return (
    <div className="col" ref={box}>
      {practices.map((p, i) => {
        const at = `${path}.practices.${i}`, name = p.title || t('pluginBuilderPlanWhat'); // 读屏念完名字，会接着念选的是几次、几分钟
        const edit = (change: Partial<Practice>) => onChange(practices.map((x) => (x.id === p.id ? { ...x, ...change } : x)));
        return (
          <div key={p.id} className="card col practice">
            <div className="row between"><Label>{t('pluginBuilderPlanWhat')}</Label>{practices.length > 1 && <Remove onClick={() => onChange(practices.filter((x) => x.id !== p.id))} />}</div>
            <Input name={t('pluginBuilderPlanWhat')} value={p.title} max={limits[`planPractice${inLang}`]} issue={issueAt(b, `${at}.title`)} onChange={(title) => edit({ title })} />
            <div className="two">
              <Count name={name} text="pluginBuilderPlanTimes" value={p.timesPerWeek} to={limits.planTimes} wrong={tooOften && wrong} onChange={(n) => edit({ timesPerWeek: n })} />
              <Count name={name} text="pluginBuilderPlanMinutes" value={p.minutes} from={limits.planMinutesMin} to={limits.planMinutesMax} step={5} onChange={(n) => edit({ minutes: n })} />
            </div>
            <Input name={t('pluginBuilderPlanHow')} placeholder={t('pluginBuilderPlanHow')} value={p.howTo} rows={2} issue={issueAt(b, `${at}.howTo`)} onChange={(howTo) => edit({ howTo })} />
          </div>
        );
      })}
      {tooOften && <span id={wrong} className="error small">{issueText(tooOften)}</span>}
      {practices.length < max && <button type="button" className="link add" onClick={() => onChange([...practices, blankPractice()])}>{t('pluginBuilderPlanAddPractice', { max })}</button>}
    </div>
  );
}

// 几周、几次、几分钟，从现成的里选。存着的不在里面也列出来，不悄悄换掉。wrong：不对时，写着原因的那句的 id
type CountProps = { label?: string; name?: string; text: Key; value: number; from?: number; to: number; step?: number; wrong?: string; onChange: (value: number) => void };
function Count({ label, name, text, value, from = 1, to, step = 1, wrong, onChange }: CountProps) {
  const id = useId(), all = Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
  return (
    <div className="field">
      {label && <label className="lab" htmlFor={id}>{label}</label>}
      <select id={id} className="inp" aria-label={name} aria-invalid={wrong ? true : undefined} aria-describedby={wrong} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {[...new Set([...all, value])].sort((a, b) => a - b).map((count) => <option key={count} value={count}>{t(text, { count })}</option>)}
      </select>
    </div>
  );
}
