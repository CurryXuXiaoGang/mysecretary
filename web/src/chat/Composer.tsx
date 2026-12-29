import { MouseEvent, useState } from 'react';
import { t } from '../i18n';
import { shouldSend } from '../shouldSend';
import { Context } from '../types';
import { useChat } from './store';

export type Draft = [string, (value: string) => void];

// 按下按钮时不让它抢走光标：手机键盘不收起来，发完接着打
// oxlint-disable-next-line react/only-export-components
export const keepFocus = (e: MouseEvent) => e.preventDefault();

// 只有触屏的设备，键盘按不出 Shift 加回车：回车就是换行，点「发送」才发
const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

export function Composer({ context, hint, draft: [draft, setDraft] }: { context?: Context; hint: string; draft: Draft }) {
  const { send, streaming, noCredits } = useChat();
  const [warning, setWarning] = useState('');
  const submit = () => {
    const text = draft.trim();
    if (!text || streaming || noCredits) return;
    if (text.length > 500) return setWarning(t('tooLong'));
    setDraft('');
    setWarning('');
    void send(text, context);
  };
  return (
    <>
      {warning && <div className="banner">{warning}</div>}
      <div className="composer">
        {/* data-text 垫在输入框下面，把它撑到和内容一样高 */}
        <div className="grower" data-text={draft}>
          <textarea rows={1} aria-label={hint} value={draft} disabled={noCredits} placeholder={noCredits ? t('noCreditsHint') : hint}
            onChange={(e) => { setDraft(e.target.value); setWarning(''); }}
            onKeyDown={(e) => {
              const enter = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
              if (!shouldSend(enter) || touchOnly()) return;
              e.preventDefault();
              submit();
            }} />
        </div>
        <button className="primary" disabled={streaming || noCredits} onMouseDown={keepFocus} onClick={submit}>{t('send')}</button>
      </div>
    </>
  );
}
