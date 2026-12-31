import { ReactNode } from 'react';
import { t } from '../i18n';
import { onTap } from '../onTap';
import { Basics, DailyRequest, Fields, Lines, Talk, TalkNote, WithExamples } from './basics';
import { CardView, Input, Label, Note, Options, Toggle } from './controls';
import { editDraft, issueAt } from './edit';
import { Step } from './flow';
import { More } from './more';
import { PlanStages, PlanWish } from './plan';
import { LogRemind, RemindSetup, RemindTime } from './remind';
import { Result } from './result';
import { current, triedFor } from './state';
import { Builder } from './useBuilder';

type P = { b: Builder };

const Purposes = ({ b }: P) => (
  <>
    <h3>{t('pluginBuilderPurposeTitle')}</h3>
    {b.info.purposes.map((p) => (
      <button key={p.kind} type="button" className="option" onClick={onTap(() => b.dispatch({ type: 'choose', purpose: p }))}><b>{p.title}</b><small>{p.description}</small></button>
    ))}
  </>
);

const LogDaily = ({ b }: P) => {
  const { draft } = current(b.state), on = draft.daily === 'records_summary', sample = b.scenes?.find((s) => s.type === 'daily');
  return (
    <>
      <h3>{t('pluginBuilderGlanceTitle')}</h3>
      <Toggle text={t('pluginBuilderGlance')} on={on} onChange={(v) => editDraft(b, { daily: v ? 'records_summary' : 'none' })} />
      {on && sample && <CardView name={draft.name} blocks={sample.card.blocks} />}
    </>
  );
};

// 试写一次：真的按现在的要求写一遍，约扣 1 点，可以不点；结果不保存
const Try = ({ b, daily }: P & { daily?: boolean }) => {
  const { material, failed } = current(b.state), written = triedFor(b.state, b.request)?.text;
  const reason = failed?.prompt === b.request ? failed.reason : undefined;
  return (
    <div className="col">
      {!daily && (
        <Input label={t('pluginBuilderTryTitle')} placeholder={t('pluginBuilderMaterialHint')} value={material} rows={2} onChange={(text) => b.dispatch({ type: 'material', text })} />
      )}
      <button type="button" className="outlined" disabled={b.trying || !b.canTry} onClick={onTap(() => void b.tryWrite())}>{t(b.trying ? 'pluginBuilderTrying' : 'pluginBuilderTry')}</button>
      {reason && !b.trying && <span className="error small" role="alert">{reason}</span>}
      {written !== undefined && <><CardView name={current(b.state).draft.name} blocks={[{ type: 'text', text: written }]} /><Note>{t(daily ? 'pluginBuilderTryAgainHere' : 'pluginBuilderTryAgain')}</Note></>}
    </div>
  );
};

const DailySetup = ({ b }: P) => (
  <>
    <Basics b={b} />
    <Label>{t('pluginBuilderSourceTitle')}</Label>
    {/* 自己写好的，点开插件能看到全部；AI 现写的没有可列的 */}
    <Options name={t('pluginBuilderSourceTitle')} value={current(b.state).draft.daily === 'model' ? 'model' : 'pool'}
      onChange={(v) => editDraft(b, { daily: v, page: v === 'pool' ? 'pool' : 'none' })}
      options={[['pool', t('pluginBuilderSourceOwn'), t('pluginBuilderSourceOwnHint')], ['model', t('pluginBuilderSourceAi'), t('pluginBuilderSourceAiHint')]]} />
  </>
);
const DailyContent = ({ b }: P) => (current(b.state).draft.daily === 'model'
  ? <><h3>{t('pluginBuilderRequestTitle')}</h3><DailyRequest b={b} /><Try b={b} daily /></>
  : <><h3>{t('pluginBuilderLinesTitle')}</h3><Lines b={b} /></>);

const WriteSetup = ({ b }: P) => {
  const { abilities } = current(b.state).draft, { prompt } = abilities[0];
  return (
    <WithExamples b={b}>
      <Basics b={b} />
      <Input label={t('pluginBuilderRequestLabel')} placeholder={t('pluginBuilderRequestHint')} value={prompt} rows={3} issue={issueAt(b, 'abilities.0.prompt')}
        note={t('pluginBuilderRequestNote', { count: prompt.trim().length, max: b.info.limits.prompt })}
        onChange={(v) => editDraft(b, { abilities: abilities.map((a, i) => (i ? a : { ...a, prompt: v })) })} />
    </WithExamples>
  );
};

const views: Record<Step, (p: P) => ReactNode> = {
  logSetup: ({ b }) => <WithExamples b={b}><Basics b={b} /><Fields b={b} /></WithExamples>,
  logTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} label={t('pluginBuilderSaySave')} /><Talk b={b} index={1} label={t('pluginBuilderSayAsk')} /><TalkNote b={b} text={t('pluginBuilderTalkHint')} /></>,
  logDaily: LogDaily, logRemind: LogRemind, dailySetup: DailySetup, dailyContent: DailyContent, writeSetup: WriteSetup,
  writeTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} /><Try b={b} /></>,
  inboxSetup: ({ b }) => <><Basics b={b} /><Talk b={b} index={0} label={t('pluginBuilderSayStore')} /><Talk b={b} index={1} label={t('pluginBuilderSayPlan')} /><TalkNote b={b} text={t('pluginBuilderInboxHint')} /></>,
  remindSetup: RemindSetup, remindTime: RemindTime, planWish: PlanWish, planStages: PlanStages, result: Result, more: More,
};
export function StepView({ b }: P) {
  const View = b.state.step === null ? Purposes : views[b.state.step];
  return <View b={b} />;
}
