import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { Context, User } from '../types';
import { Messages } from './Chat';
import { Composer, keepFocus } from './Composer';
import { DraftState } from './draft';
import { NoCredits } from './NoCredits';
import { useChat } from './store';

// 手机宽度「日历」标签和复盘页底部的聊天框：平时只有输入框，发出一句就在上面展开，占内容区的一半，可以收起。
// 展开后是和「聊天」标签同一段对话；「日历」标签的草稿也是同一份。收着时算看不到聊天，每日卡片等展开或者切过去再放出来
type Props = { context?: Context; hint: string; draft: DraftState; user: User; entry?: string };
export function InlineChat({ context, hint, draft, user, entry }: Props) {
  const { streaming, noCredits } = useChat();
  const [open, setOpen] = useState(false);
  const was = useRef(streaming);
  useEffect(() => {
    if (streaming && !was.current) setOpen(true);
    was.current = streaming;
  }, [streaming]);
  const label = t(open ? 'inlineChatCollapse' : 'inlineChatExpand');
  return (
    <div className={open ? 'inlinechat open' : 'inlinechat'}>
      <button className="handle" aria-label={label} title={label} aria-expanded={open} onMouseDown={keepFocus} onClick={() => setOpen(!open)}>{open ? '▾' : '▴'}</button>
      {open ? <Messages user={user} /> : noCredits && <NoCredits />}
      {/* 展开和收起都是同一个输入框：光标不跳走，手机键盘不收起来 */}
      <Composer context={context} hint={hint} draft={draft} entry={entry} />
    </div>
  );
}
