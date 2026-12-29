import { Fragment, ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getLang, Key, t } from '../i18n';
import { PluginIcon } from '../plugins/PluginIcon';
import { Chips, Input, Label, Note, Pick, Remove } from './controls';
import { blankField, Field, FieldType } from './draft';
import { byKey, editDraft, issueAt, useFocusNew } from './edit';
import { current } from './state';
import { Builder } from './useBuilder';

// 几类用途都用的几块：现成的例子、名字和图标、每次记什么、怎么跟秘书说

function Examples({ b }: { b: Builder }) {
  const all = b.state.pluginId === null ? b.state.purpose!.examples : []; // 编辑时没有
  if (all.length < 2) return null;
  return (
    <div className="col">
      <Note>{t('pluginBuilderExamplesHint')}</Note>
      <Chips name={t('pluginBuilderExamplesHint')} options={all.map((e) => [e.id, e.label])} value={b.state.exampleId} onChange={(id) => b.dispatch({ type: 'example', id })} />
    </div>
  );
}

// 上面一排例子，下面是选中那个的内容。换一个，下面重新画，展开过的收起来；那一排留着，只用键盘的人光标不丢
export const WithExamples = ({ b, children }: { b: Builder; children: ReactNode }) => <><Examples b={b} /><Fragment key={b.state.exampleId}>{children}</Fragment></>;

// 图标上的字：中文留最后输入的一个汉字，英文留前两个字母、转大写
const cleanGlyph = (lang: 'zh' | 'en') => (raw: string) =>
  (lang === 'zh' ? raw.match(/[\u4e00-\u9fff]/g)?.at(-1) ?? '' : raw.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase());

// 图标、颜色、简介都替用户配好了，收成一行，点「改」才展开；有没填好的就自己展开，填好了也不收，免得正打着字框没了
export function Basics({ b }: { b: Builder }) {
  const { draft } = current(b.state), { limits, colors } = b.info, { lang } = b.state;
  const bad = ['icon.glyph', 'icon.color', 'intro'].some((path) => issueAt(b, path));
  const [open, setOpen] = useState(bad);
  if (bad && !open) setOpen(true);
  return (
    <>
      <Input label={t('pluginBuilderName')} value={draft.name} max={limits.name} issue={issueAt(b, 'name')} onChange={(name) => editDraft(b, { name })} />
      <div className="card row">
        <PluginIcon icon={draft} />
        <span className="grow"><span className="intro">{draft.intro}</span><span className="weak">{t('pluginBuilderReady')}</span></span>
        <button type="button" className="link" disabled={bad} aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? 'pluginBuilderCollapse' : 'pluginBuilderChange')}</button>
      </div>
      {open && (
        <>
          <Input label={t('pluginBuilderIntro')} value={draft.intro} max={limits[lang === 'zh' ? 'introZh' : 'introEn']} issue={issueAt(b, 'intro')} onChange={(intro) => editDraft(b, { intro })} />
          <Input label={t('pluginBuilderGlyph')} value={draft.glyph} clean={cleanGlyph(lang)} issue={issueAt(b, 'icon.glyph')} onChange={(glyph) => editDraft(b, { glyph })} />
          <Label>{t('pluginBuilderColor')}</Label>
          <div className="chips" role="radiogroup" aria-label={t('pluginBuilderColor')}>
            {colors.map((color, i) => (
              <input key={color} type="radio" name="plugin-color" className="dot" style={{ color }} aria-label={t('pluginBuilderColorN', { n: i + 1 })}
                checked={color === draft.color} onChange={() => editDraft(b, { color })} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

const typeNames: Record<FieldType, Key> = {
  text: 'pluginBuilderFieldText', number: 'pluginBuilderFieldNumber', boolean: 'pluginBuilderFieldBoolean', choice: 'pluginBuilderFieldChoice',
};
const typeHints: Record<FieldType, Key> = {
  text: 'pluginBuilderFieldHintText', number: 'pluginBuilderFieldHint', boolean: 'pluginBuilderFieldHintBoolean', choice: 'pluginBuilderFieldHintChoice',
};
// 选项写在一行里，用逗号或顿号分开
const splitOptions = (raw: string) => raw.split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
const sameList = (split: (raw: string) => string[]) => (a: string, c: string) => `${split(a)}` === `${split(c)}`;

function FieldCard({ b, field, index }: { b: Builder; field: Field; index: number }) {
  const path = `record.fields.${index}`, { recorded, lang } = b.state, { limits } = b.info, { fields } = current(b.state).draft;
  const locked = field.key !== undefined && recorded.some((r) => r.key === field.key); // 已经有记录：不能删、不能改类型
  const bad = ['label', 'unit', 'options'].some((part) => issueAt(b, `${path}.${part}`));
  const [open, setOpen] = useState(bad || !field.label);
  if (bad && !open) setOpen(true);
  const card = useRef<HTMLDivElement>(null);
  const name = field.label || t('pluginBuilderFieldsTitle'); // 读屏念完名字，会接着念选的是哪个
  const edit = (change: Partial<Field>) => editDraft(b, { fields: fields.map((f) => (f.id === field.id ? { ...f, ...change } : f)) });
  const agg = field.type === 'number' && (
    <Pick name={`${name} ${t('pluginBuilderAggSum')} / ${t('pluginBuilderAggLatest')}`} value={field.latestOnly ? 'latest' : 'sum'} onChange={(v) => edit({ latestOnly: v === 'latest' })}
      options={[['sum', t('pluginBuilderAggSum')], ['latest', t('pluginBuilderAggLatest')]]} />
  );
  if (!open) {
    const extra = field.type === 'number' ? field.unit : field.type === 'choice' ? field.options.join(getLang() === 'zh' ? '、' : ', ') : '';
    return (
      <div className="card row fieldrow">
        <button type="button" className="grow" aria-expanded={false} onClick={(e) => {
          flushSync(() => setOpen(true));
          if (byKey(e)) card.current?.querySelector('input')?.focus();
        }}>
          <span className="grow">{field.label}</span><span className="weak">{[t(typeNames[field.type]), extra].filter(Boolean).join(' · ')}</span>
        </button>
        {agg}
      </div>
    );
  }
  return (
    <div className="card col" ref={card}>
      <div className="row top">
        <Input name={t('pluginBuilderFieldsTitle')} placeholder={t(typeHints[field.type])} value={field.label} max={limits.fieldLabel} issue={issueAt(b, `${path}.label`)} onChange={(label) => edit({ label })} />
        {fields.length > 1 && !locked && <Remove onClick={() => editDraft(b, { fields: fields.filter((f) => f.id !== field.id) })} />}
      </div>
      <div className="chips">
        <Pick name={name} value={field.type} disabled={locked} onChange={(type) => edit({ type })}
          options={(Object.keys(typeNames) as FieldType[]).map((x) => [x, t(typeNames[x])])} />
        {field.type === 'number' && (
          <div className="unit"><Input name={t('pluginBuilderUnitHint')} placeholder={t('pluginBuilderUnitHint')} value={field.unit} issue={issueAt(b, `${path}.unit`)} onChange={(unit) => edit({ unit })} /></div>
        )}
        {agg}
      </div>
      {field.type === 'choice' && (
        <Input name={t('pluginBuilderOptionsHint')} placeholder={t('pluginBuilderOptionsHint')} value={field.options.join(lang === 'zh' ? '，' : ', ')} same={sameList(splitOptions)}
          issue={issueAt(b, `${path}.options`)} onChange={(raw) => edit({ options: splitOptions(raw) })} />
      )}
    </div>
  );
}

export function Fields({ b }: { b: Builder }) {
  const { fields } = current(b.state).draft, max = b.info.limits.fields ?? Infinity;
  const box = useFocusNew(fields.map((f) => f.id));
  return (
    <div className="col" ref={box}>
      <Label>{t('pluginBuilderFieldsTitle')}</Label>
      {fields.map((f, i) => <FieldCard key={f.id} b={b} field={f} index={i} />)}
      {fields.length < max && <button type="button" className="link add" onClick={() => editDraft(b, { fields: [...fields, blankField()] })}>{t('pluginBuilderAddItem', { max })}</button>}
    </div>
  );
}

// 第 index 项本事「你会怎么跟秘书说」
export const Talk = ({ b, index, label, placeholder }: { b: Builder; index: number; label?: string; placeholder?: string }) => (
  <Input label={label} name={placeholder ?? t('pluginBuilderTalkTitle')} placeholder={placeholder} value={current(b.state).draft.abilities[index].example}
    issue={issueAt(b, `abilities.${index}.example`)} onChange={(text) => b.dispatch({ type: 'say', index, text })} />
);
// 以前建的插件没写过例句、用的是当时设的「什么时候用」：说清楚还在用，别说「替你写好了」
export const TalkNote = ({ b, text }: { b: Builder; text: string }) =>
  <Note>{current(b.state).draft.abilities.some((a) => !a.example.trim() && a.when) ? t('pluginBuilderTalkOld') : text}</Note>;

// 自己写好的内容：一行一条，空行不算
const splitLines = (raw: string) => raw.split('\n').map((x) => x.trim()).filter(Boolean);
export function Lines({ b }: { b: Builder }) {
  const { pool, poolOrder } = current(b.state).draft;
  return (
    <>
      <Input name={t('pluginBuilderLinesTitle')} value={pool.join('\n')} same={sameList(splitLines)} rows={4}
        note={pool.length ? t('pluginBuilderLinesCount', { count: pool.length }) : t('pluginBuilderLinesHint')}
        issue={b.issues.find((i) => i.path.startsWith('daily.pool'))} onChange={(raw) => editDraft(b, { pool: splitLines(raw) })} />
      <Label>{t('pluginBuilderOrderTitle')}</Label>
      <Chips name={t('pluginBuilderOrderTitle')} value={poolOrder} onChange={(v) => editDraft(b, { poolOrder: v })}
        options={[['sequential', t('pluginBuilderPoolOrderSequential')], ['random', t('pluginBuilderOrderShuffled')]]} />
    </>
  );
}
// 每天现写的：写给 AI 的要求
export function DailyRequest({ b }: { b: Builder }) {
  const { dailyPrompt } = current(b.state).draft;
  return (
    <Input name={t('pluginBuilderRequestTitle')} placeholder={t('pluginBuilderRequestHint')} value={dailyPrompt} rows={3} issue={issueAt(b, 'daily.prompt')}
      note={t('pluginBuilderRequestDailyNote', { count: dailyPrompt.trim().length, max: b.info.limits.prompt })} onChange={(v) => editDraft(b, { dailyPrompt: v })} />
  );
}
