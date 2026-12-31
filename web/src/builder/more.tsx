import { ReactNode } from 'react';
import { Key, t } from '../i18n';
import { Basics, DailyRequest, Fields, Lines, Talk } from './basics';
import { Chips, Input, Pick, Remove } from './controls';
import { Ability, Action, blankAbility, blankField, Daily, PageShow } from './draft';
import { editDraft, issueAt, useFocusNew } from './edit';
import { MorePlan } from './plan';
import { MoreRemind } from './remind';
import { current } from './state';
import { Builder } from './useBuilder';

// 更多设置：一页列出全部选项，给想混着搭的人
type P = { b: Builder };
const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="part"><b>{title}</b>{children}</section>;
// 选了不记东西、这一项却要用到记下的东西：在它旁边标出来
const UsesSaves = ({ b, path }: P & { path: string }) => issueAt(b, path)?.problem === 'saves' && <span className="error small">{t('pluginBuilderUsesSaves')}</span>;

const does: Record<Action, Key> = { add_record: 'pluginBuilderDoesSave', show_recent: 'pluginBuilderDoesRecent', ask_model: 'pluginBuilderDoesWrite', suggest_tasks: 'pluginBuilderDoesPlan' };
function AbilityCard({ b, ability: a, index }: P & { ability: Ability; index: number }) {
  const { abilities, hasRecord } = current(b.state).draft, { limits } = b.info;
  const edit = (change: Partial<Ability>) => editDraft(b, { abilities: abilities.map((x) => (x.id === a.id ? { ...x, ...change } : x)) });
  // 整理成任务带的是还存着的全部，天数只表示「带」；让 AI 写带最近几天的，以前设过的照旧，没有就是 7 天
  const days = a.action === 'suggest_tasks' ? limits.recentDays ?? 31 : a.recentDays || 7;
  return (
    <div className="card col">
      <div className="row between">
        <Pick name={t('pluginBuilderPartDoes')} value={a.action} options={(Object.keys(does) as Action[]).map((x) => [x, t(does[x])])} onChange={(action) => b.dispatch({ type: 'does', index, action })} />
        <Remove onClick={() => editDraft(b, { abilities: abilities.filter((x) => x.id !== a.id) })} />
      </div>
      <UsesSaves b={b} path={`abilities.${index}.action`} />
      <Talk b={b} index={index} placeholder={t('pluginBuilderSayHint')} />
      {(a.action === 'ask_model' || a.action === 'suggest_tasks') && (
        <>
          <Input name={t('pluginBuilderRequestLabel')} placeholder={t('pluginBuilderRequestLabel')} value={a.prompt} max={limits.prompt} rows={2} issue={issueAt(b, `abilities.${index}.prompt`)} onChange={(prompt) => edit({ prompt })} />
          {hasRecord && (
            <label className="small"><input type="checkbox" checked={a.recentDays > 0} onChange={(e) => edit({ recentDays: e.target.checked ? days : 0 })} />
              {a.action === 'suggest_tasks' ? t('pluginBuilderWithStored') : t('pluginBuilderWithRecent', { days })}</label>
          )}
        </>
      )}
    </div>
  );
}

export function More({ b }: P) {
  const { draft: d } = current(b.state), max = b.info.limits.abilities ?? Infinity;
  const box = useFocusNew(d.abilities.map((a) => a.id));
  const daily: [Daily, string][] = [
    ['none', t('pluginBuilderCardNone')], ...(d.hasRecord || d.daily === 'records_summary' ? [['records_summary', t('pluginBuilderCardSummary')] as [Daily, string]] : []),
    ['pool', t('pluginBuilderCardOwn')], ['model', t('pluginBuilderCardAi')],
  ];
  const page: [PageShow, string][] = [
    ...(d.hasRecord || d.page === 'records' ? [['records', t('pluginBuilderSeeSaved')] as [PageShow, string]] : []),
    ...(d.daily === 'pool' ? [['pool', t('pluginBuilderSeeLines')] as [PageShow, string]] : []), ['text', t('pluginBuilderSeeText')], ['none', t('pluginBuilderSeeIntro')],
  ];
  const setDaily = (v: Daily) => editDraft(b, {
    daily: v,
    // 点开看的是写好的内容，卡片却不再用它：换成记过的内容，没有就只剩简介。换成写好的一批、点开还什么都没有：就看全部内容
    page: v !== 'pool' && d.page === 'pool' ? (d.hasRecord ? 'records' : 'none') : v === 'pool' && !d.hasRecord && d.page === 'none' ? 'pool' : d.page,
  });
  return (
    <>
      <Part title={t('pluginBuilderPartBasics')}><Basics b={b} /></Part>
      <Part title={t('pluginBuilderPartSaves')}>
        {/* 已经有记录的不能改成不记 */}
        <Chips name={t('pluginBuilderPartSaves')} value={d.hasRecord ? 'yes' : 'no'}
          options={[['yes', t('pluginBuilderSavesYes')], ...(b.state.recorded.length ? [] : [['no', t('pluginBuilderSavesNo')] as ['no', string]])]}
          onChange={(v) => editDraft(b, { hasRecord: v === 'yes', fields: v === 'yes' && !d.fields.length ? [blankField()] : d.fields })} />
        {d.hasRecord && <Fields b={b} />}
      </Part>
      <Part title={t('pluginBuilderPartDoes')}>
        <div className="col" ref={box}>
          {d.abilities.map((a, i) => <AbilityCard key={a.id} b={b} ability={a} index={i} />)}
          {d.abilities.length < max && (
            <button type="button" className="link add" onClick={() => editDraft(b, { abilities: [...d.abilities, { ...blankAbility(), action: d.hasRecord ? 'add_record' : 'ask_model' }] })}>{t('pluginBuilderAddDoes', { max })}</button>
          )}
        </div>
      </Part>
      <Part title={t('pluginBuilderPartDaily')}>
        <Chips name={t('pluginBuilderPartDaily')} options={daily} value={d.daily} onChange={setDaily} />
        <UsesSaves b={b} path="daily.source" />
        {d.daily === 'pool' && <Lines b={b} />}
        {d.daily === 'model' && <DailyRequest b={b} />}
      </Part>
      <Part title={t('pluginBuilderPartPage')}>
        <Chips name={t('pluginBuilderPartPage')} options={page} value={d.page} onChange={(v) => editDraft(b, { page: v })} />
        <UsesSaves b={b} path="page.show" />
        {d.page === 'text' && (
          <Input name={t('pluginBuilderSeeText')} placeholder={t('pluginBuilderPageTextHint')} value={d.pageText} max={b.info.limits.pageText} rows={2} issue={issueAt(b, 'page.text')} onChange={(pageText) => editDraft(b, { pageText })} />
        )}
      </Part>
      <Part title={t('pluginBuilderPartRemind')}><MoreRemind b={b} /></Part>
      <Part title={t('pluginBuilderPartPlan')}><MorePlan b={b} /></Part>
    </>
  );
}
