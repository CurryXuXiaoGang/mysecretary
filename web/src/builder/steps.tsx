import { ReactNode } from 'react';
import { t } from '../i18n';
import { onTap } from '../onTap';
import { Basics, Fields, Talk, TalkNote, WithExamples } from './basics';
import { Input, Label, Options } from './controls';
import { editDraft, issueAt } from './edit';
import { Step } from './flow';
import { current } from './state';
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

const views: Partial<Record<Step, (p: P) => ReactNode>> = {
  logSetup: ({ b }) => <WithExamples b={b}><Basics b={b} /><Fields b={b} /></WithExamples>,
  logTalk: ({ b }) => <><h3>{t('pluginBuilderTalkTitle')}</h3><Talk b={b} index={0} label={t('pluginBuilderSaySave')} /><Talk b={b} index={1} label={t('pluginBuilderSayAsk')} /><TalkNote b={b} text={t('pluginBuilderTalkHint')} /></>,
  dailySetup: DailySetup, writeSetup: WriteSetup,
  inboxSetup: ({ b }) => <><Basics b={b} /><Talk b={b} index={0} label={t('pluginBuilderSayStore')} /><Talk b={b} index={1} label={t('pluginBuilderSayPlan')} /><TalkNote b={b} text={t('pluginBuilderInboxHint')} /></>,
};
export function StepView({ b }: P) {
  const View = b.state.step === null ? Purposes : views[b.state.step];
  return View && <View b={b} />;
}
