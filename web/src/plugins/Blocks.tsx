import { ChangeEvent, KeyboardEvent, MouseEvent, useState } from 'react';
import { CopyButton } from '../copy';
import { t } from '../i18n';
import { shouldSend } from '../shouldSend';
import { PluginAction, PluginBlock, PluginCardItem } from './types';
import { isUrl } from './url';

type OnAction = (action: PluginAction, text?: string) => void;
type Of<T extends PluginBlock['type']> = Extract<PluginBlock, { type: T }>;
type Acting<T extends PluginBlock['type']> = { block: Of<T>; onAction: OnAction; busy: boolean };

// 与手机端一致：有全文用全文，否则标题、正文、链接网址各一行
// oxlint-disable-next-line react/only-export-components
export const cardCopy = (c: PluginCardItem) => c.copy_text || [c.title, c.body, c.link?.url].filter(Boolean).join('\n');

// 双击只算一次：第一下可能已经换来新页面，第二下会落在那里刚出现的按钮上，比如「删除」。
// detail 是同一处连点的第几下，用键盘按的是 0
const onTap = (run: () => void) => (e: MouseEvent) => { if (e.detail <= 1) run(); };
// 按住回车不放会一直触发，只认第一下
const onEnter = (submit: () => void) => (e: KeyboardEvent) => {
  if (e.repeat || !shouldSend({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
  e.preventDefault();
  submit();
};

function Card({ item, onAction, busy }: { item: PluginCardItem; onAction?: OnAction; busy: boolean }) {
  const { title, body, meta, tags = [], link, action } = item;
  const href = link && isUrl(link.url, 'http:', 'https:') ? link.url : undefined;
  const text = cardCopy(item);
  const copy = text && <CopyButton text={text} />;
  const note = (meta || tags.length > 0) && (
    <>{meta && <span className="weak">{meta}</span>}{tags.map((x, i) => <span key={i} className="tag">{x}</span>)}</>
  );
  // 没有标题和正文时，附注和标签就是能点的那部分
  const bare = !title && !body;
  const main = bare ? note : <>{title && <b>{title}</b>}{body && <span className="body">{body}</span>}</>;
  const rest = !bare && note;
  return (
    <li className="card copyable">
      {action && onAction && main
        ? <button className="hit" disabled={busy} onClick={onTap(() => onAction(action))}>{main}</button>
        : main && <div>{main}</div>}
      {(rest || (!href && copy)) && <div className="row foot">{rest}{!href && copy}</div>}
      {href && (
        <div className="row foot">
          <a href={href} target="_blank" rel="noopener noreferrer">{link!.label || t('viewOriginal')}</a>
          {copy}
        </div>
      )}
    </li>
  );
}

// 等结果时两种框都用 readOnly，不用 disabled：disabled 会让正在写字的人丢掉焦点
function Search({ block, onAction, busy }: Acting<'search'>) {
  const [text, setText] = useState(block.value ?? '');
  // 可以空着提交，用来清除搜索
  const submit = () => { if (!busy) onAction(block.action, text.trim() || undefined); };
  return (
    <div className="row">
      <input type="search" aria-label={block.placeholder} placeholder={block.placeholder} value={text} readOnly={busy}
        onChange={(e) => setText(e.target.value)} onKeyDown={onEnter(submit)} />
      <button className="outlined" disabled={busy} onClick={onTap(submit)}>{t('search')}</button>
    </div>
  );
}

function Input({ block, onAction, busy }: Acting<'input'>) {
  const [text, setText] = useState('');
  const ready = !busy && text.trim() !== '';
  const submit = () => { if (ready) onAction(block.action, text); };
  const field = {
    'aria-label': block.placeholder, placeholder: block.placeholder, value: text, readOnly: busy,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value),
  };
  return (
    <div className="entry">
      {block.multiline ? <textarea rows={2} {...field} /> : <input {...field} onKeyDown={onEnter(submit)} />}
      <button className="primary" disabled={!ready} onClick={onTap(submit)}>{block.submitLabel}</button>
    </div>
  );
}

type Props = { onAction?: OnAction; busy?: boolean };
function Block({ block, onAction, busy = false }: Props & { block: PluginBlock }) {
  switch (block.type) {
    case 'section': return <h3>{block.title}</h3>;
    case 'text': return (
      <div className="copyable">
        <span className="notes">{block.text}</span>
        {block.text && <CopyButton text={block.text} always={block.copyable} />}
      </div>
    );
    case 'card_list': return (
      <ul className="cards">{block.items.map((item, i) => <Card key={i} item={item} onAction={onAction} busy={busy} />)}</ul>
    );
    case 'buttons': return onAction && (
      <div className="row choices">
        {block.buttons.map((b, i) => (
          <button key={i} className={b.style === 'primary' ? 'primary' : 'outlined'} disabled={busy} onClick={onTap(() => onAction(b.action))}>{b.label}</button>
        ))}
      </div>
    );
    case 'search': return onAction && <Search block={block} onAction={onAction} busy={busy} />;
    case 'input': return onAction && <Input block={block} onAction={onAction} busy={busy} />;
    case 'empty': return <div className="empty"><b>{block.title}</b>{block.body && <span className="body">{block.body}</span>}</div>;
    case 'notice': return (
      <div className={block.tone === 'warning' ? 'notice warning copyable' : 'notice copyable'}>
        <span className="notes">{block.text}</span>
        {block.text && <CopyButton text={block.text} />}
      </div>
    );
    default: return null; // 以后新加的积木：跳过，其余照常
  }
}

// 插件页和聊天卡片共用。不传 onAction 时只能看：带动作的卡片是普通卡片，按钮、搜索、输入不画。
// 积木之间的间距由外层定
export function Blocks({ blocks, ...rest }: Props & { blocks: PluginBlock[] }) {
  return blocks.map((block, i) => <Block key={i} block={block} {...rest} />);
}
