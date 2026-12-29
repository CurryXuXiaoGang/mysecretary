import { ReactNode, useState } from 'react';
import { testMode } from '../api';
import { t } from '../i18n';
import { PluginIcon } from '../plugins/PluginIcon';
import { RingsHere } from '../reminders/RemindHere';
import { Basics, WithExamples } from './basics';
import { Chips, Input, Label, Note, Remove, Toggle } from './controls';
import { Draft } from './draft';
import { editDraft, issueAt } from './edit';
import { addTime, EVERY_DAY, inOrder, remindDays, toggleDay, turnRemind, WORKDAYS } from './flow';
import { current } from './state';
import { Builder } from './useBuilder';

// 到点提醒：几点、哪几天、说什么、通知的样子。这里不申请浏览器的通知权限，要在设置页打开

const WhoRings = () => <div className="notice">{t(testMode.on() ? 'pluginReminderTestAccount' : 'pluginBuilderRemindOnPhone')} <RingsHere /></div>;
const Switch = ({ b, text }: { b: Builder; text: string }) => {
  const on = current(b.state).draft.remindOn;
  return (
    <>
      <Toggle text={text} on={on} onChange={(v) => b.dispatch({ type: 'edit', change: (d) => turnRemind(d, v, b.state.lang) })} />
      {!on && b.state.reminded && <Note>{t('pluginStopsLater')}</Note>}
    </>
  );
};

// 每个时间一个框，改了就算数。光标离开这一排再排先后、去重复：边打边排的话，正在改的框、正要点的 × 会跑掉
function Times({ b }: { b: Builder }) {
  const { remindTimes: times } = current(b.state).draft, max = b.info.limits.remindTimes ?? Infinity;
  const [typing, setTyping] = useState<{ at: number; text: string } | null>(null); // 正在改的框里是什么：清空了、没填完的，时间先不动
  const set = (remindTimes: string[]) => editDraft(b, { remindTimes });
  const type = (at: number, text: string) => {
    setTyping({ at, text });
    if (/^\d\d:\d\d$/.test(text)) set(times.map((x, i) => (i === at ? text : x)));
  };
  // 加一个 9:00，已经有了就往后找一个整点
  const free = () => Array.from({ length: 24 }, (_, i) => `${String((9 + i) % 24).padStart(2, '0')}:00`).find((x) => !times.includes(x))!;
  return (
    <>
      <Label>{t('pluginBuilderRemindTimes')}</Label>
      <div className="chips" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) set(inOrder(times)); }}>
        {times.map((time, i) => (
          <span key={i} className="row time">
            <input type="time" aria-label={t('pluginBuilderRemindTimes')} value={typing?.at === i ? typing.text : time}
              onChange={(e) => type(i, e.target.value)} onBlur={() => setTyping(null)} />
            <Remove onClick={() => { setTyping(null); set(times.filter((_, x) => x !== i)); }} />
          </span>
        ))}
        {times.length < max && <button type="button" className="link add" onClick={() => b.dispatch({ type: 'edit', change: (d) => addTime(d, free()) })}>{t('pluginBuilderRemindAddTime')}</button>}
      </div>
    </>
  );
}
function Days({ b }: { b: Builder }) {
  const { remindDays: days } = current(b.state).draft;
  const [custom, setCustom] = useState(remindDays(days) === 'custom'); // 点了「自己选」、还没改哪几天，七天也要露出来
  const names = t('pluginBuilderRemindDayNames').split(' ');
  return (
    <>
      <Label>{t('pluginBuilderRemindDays')}</Label>
      <Chips name={t('pluginBuilderRemindDays')} value={custom ? 'custom' : remindDays(days)}
        options={[['every', t('pluginBuilderRemindEveryDay')], ['workdays', t('pluginBuilderRemindWorkdays')], ['custom', t('pluginBuilderRemindCustom')]]}
        onChange={(v) => { setCustom(v === 'custom'); if (v !== 'custom') editDraft(b, { remindDays: v === 'every' ? EVERY_DAY : WORKDAYS }); }} />
      {custom && (
        <div className="chips">
          {EVERY_DAY.map((day) => (
            <label key={day} className="chip"><input type="checkbox" checked={days.includes(day)} onChange={() => b.dispatch({ type: 'edit', change: (d) => toggleDay(d, day) })} />{names[day - 1]}</label>
          ))}
        </div>
      )}
    </>
  );
}
const What = ({ b }: { b: Builder }) => (
  <Input label={t('pluginBuilderRemindText')} value={current(b.state).draft.remindText} max={b.info.limits.remindText} rows={1} issue={issueAt(b, 'remind.text')}
    onChange={(remindText) => editDraft(b, { remindText })} />
);
// 锁屏上的一条通知。两个系统长得不一样，只画出内容，不照着谁画
export const Push = ({ draft, text }: { draft: Draft; text: string }) => (
  <div className="push">
    <b>{inOrder(draft.remindTimes)[0]}</b>
    <div className="card row top"><PluginIcon icon={draft} size={32} /><span className="grow"><b>{draft.name}</b><span className="notes">{text}</span></span><span className="weak">{t('pluginBuilderRemindNow')}</span></div>
  </div>
);
const Preview = ({ b }: { b: Builder }) => {
  const { draft } = current(b.state);
  return draft.remindTimes.length > 0 && <><Label>{t('pluginBuilderRemindPreview')}</Label><Push draft={draft} text={draft.remindText} /><Note>{t('pluginBuilderRemindCaution')}</Note></>;
};

// 记东西第 5 步
export const LogRemind = ({ b }: { b: Builder }) => (
  <>
    <h3>{t('pluginBuilderRemindTitle')}</h3>
    <Switch b={b} text={t('pluginBuilderRemindSave')} />
    {current(b.state).draft.remindOn ? <><WhoRings /><Times b={b} /><Days b={b} /><What b={b} /><Preview b={b} /></> : <Note>{t('pluginBuilderRemindLater')}</Note>}
  </>
);
// 到点叫我第 2、3 步
export const RemindSetup = ({ b }: { b: Builder }) => <WithExamples b={b}><Basics b={b} /><What b={b} /></WithExamples>;
export const RemindTime = ({ b }: { b: Builder }) => <><h3>{t('pluginBuilderRemindTimeTitle')}</h3><WhoRings /><Times b={b} /><Days b={b} /><Preview b={b} /></>;
// 更多设置里的，样子到最后一步看
export const MoreRemind = ({ b }: { b: Builder }): ReactNode => (
  <>
    <Switch b={b} text={t('pluginBuilderRemindMe')} />
    {current(b.state).draft.remindOn && <><WhoRings /><Times b={b} /><Days b={b} /><What b={b} /><Note>{t('pluginBuilderRemindCaution')}</Note></>}
  </>
);
