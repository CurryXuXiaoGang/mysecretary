import { ReactNode, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { t } from '../i18n';
import { Blocks } from '../plugins/Blocks';
import { PluginBlock } from '../plugins/types';
import { byKey } from './edit';
import { Issue } from './flow';
import { issueText } from './problems';

// 新建插件的几步都用的小控件。单选、多选、下拉、开关都是浏览器自带的，键盘和读屏不用另做

type InputProps = {
  value: string; onChange: (value: string) => void; issue?: Issue;
  label?: string; name?: string; // name：没有标签的框，读屏念什么
  placeholder?: string; note?: string; max?: number; rows?: number;
  clean?: (raw: string) => string; // 只收某几种字时整理一下
  same?: (typed: string, value: string) => boolean; // 框里的字和 value 算不算一样：结尾多个逗号不算变
};
// 内容以 value 为准：代填、换例子时跟着变。填得不对的、填过又清空的当场标红；一直没填的只在按钮上方说
export function Input({ value, onChange, issue, label, name, placeholder, note, max, rows, clean, same = (a, b) => a === b }: InputProps) {
  const id = useId();
  const [raw, setRaw] = useState(value);
  const [typed, setTyped] = useState(false);
  const composing = useRef(false);
  const [last, setLast] = useState(value);
  if (last !== value) { // 外面换了内容
    setLast(value);
    if (!same(raw, value)) { setRaw(value); setTyped(false); }
  }
  const take = (next: string) => {
    const tidy = clean ? clean(next) : next;
    if (clean && composing.current && !tidy) return setRaw(next); // 拼音还没选字：原来的先留着
    setRaw(composing.current ? next : tidy); // 输入法还在组字：先算数，框里的字等它打完再整理，不然会打断它
    setTyped(true);
    setLast(tidy);
    onChange(tidy);
  };
  const error = issue && (!issue.missing || typed) ? issueText(issue) : '';
  const props = {
    id, value: raw, placeholder, 'aria-label': label ? undefined : name, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || note ? `${id}-note` : undefined,
    onChange: (e: { target: { value: string } }) => take(e.target.value),
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: (e: { currentTarget: { value: string } }) => { composing.current = false; if (clean) take(e.currentTarget.value); },
  };
  return (
    <div className="field">
      {label && <label className="lab" htmlFor={id}>{label}</label>}
      <div className={error ? 'inp bad' : 'inp'}>
        {rows ? <div className="grower tall" data-text={raw}><textarea rows={rows} {...props} /></div> : <input {...props} autoComplete="off" />}
        {max !== undefined && <span className="weak" aria-hidden>{raw.trim().length}/{max}</span>}
      </div>
      {(error || note) && <span id={`${id}-note`} className={error ? 'error small' : 'weak'}>{error || note}</span>}
    </div>
  );
}

export function Chips<T extends string>({ name, options, value, onChange }: { name: string; options: [T, string][]; value: T; onChange: (value: T) => void }) {
  const group = useId();
  return (
    <div className="chips" role="radiogroup" aria-label={name}>
      {options.map(([v, text]) => (
        <label key={v} className="chip"><input type="radio" name={group} checked={v === value} onChange={() => onChange(v)} />{text}</label>
      ))}
    </div>
  );
}

export function Pick<T extends string>({ name, options, value, onChange, disabled }: { name: string; options: [T, string][]; value: T; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <select className="chip" aria-label={name} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

export const Toggle = ({ text, on, onChange }: { text: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="card row"><span className="grow">{text}</span><input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
);

// 大卡片二选一
export function Options<T extends string>({ name, options, value, onChange }: { name: string; options: [T, string, string][]; value: T; onChange: (value: T) => void }) {
  const group = useId();
  return (
    <div className="col" role="radiogroup" aria-label={name}>
      {options.map(([v, title, hint]) => (
        <label key={v} className="option"><input type="radio" name={group} checked={v === value} onChange={() => onChange(v)} /><b>{title}</b><small>{hint}</small></label>
      ))}
    </div>
  );
}

// 样子和聊天里的插件卡片一样，没有「打开插件」
export const CardView = ({ name, blocks }: { name: string; blocks: PluginBlock[] }) => (
  <div className="card plugincard"><div className="row">{name}</div><Blocks blocks={blocks} plain /></div>
);
export const Label = ({ children }: { children: ReactNode }) => <div className="lab">{children}</div>;
export const Note = ({ children }: { children: ReactNode }) => <div className="weak">{children}</div>;
// 按下去时光标留在原来的框里：不然那个框一收尾，别的 × 就挪到手指下面了。双击只去掉一个。用键盘去掉一项的，光标到「再加一个」上。
// text：不画 ×，写成一句话
export const Remove = ({ text, onClick }: { text?: string; onClick: () => void }) => (
  <button type="button" className={text ? 'link error' : 'remove'} aria-label={text ? undefined : t('remove')} title={text ? undefined : t('remove')} onMouseDown={(e) => e.preventDefault()} onClick={(e) => {
    if (e.detail > 1) return;
    const list = e.currentTarget.closest('.card, .time')!.parentElement!;
    flushSync(onClick);
    if (byKey(e)) list.querySelector<HTMLElement>(':scope > .add')?.focus();
  }}>{text ?? '×'}</button>
);
