import { MouseEvent, useLayoutEffect, useRef, useState } from 'react';
import { Key, t } from '../i18n';
import { shouldSend } from '../shouldSend';
import { Context } from '../types';
import { warmUp } from '../voice/aloud';
import { canRecord } from '../voice/recorder';
import { useSpeech } from '../voice/useSpeech';
import { DraftState, NOTHING } from './draft';
import { useChat } from './store';

// 按下按钮时不让它抢走光标：手机键盘不收起来，发完接着打
// oxlint-disable-next-line react/only-export-components
export const keepFocus = (e: MouseEvent) => e.preventDefault();

// 只有触屏的设备，键盘按不出 Shift 加回车：回车就是换行，点「发送」才发
const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

export function Composer({ context, hint, draft: state }: { context?: Context; hint: string; draft: DraftState }) {
  const { send, streaming, noCredits } = useChat();
  const [draft, setDraft] = state;
  const [warning, setWarning] = useState<Key>();
  const { phase, seconds, toggle, cancel } = useSpeech(state, setWarning);
  const box = useRef<HTMLTextAreaElement>(null);
  // 识别出来的字是程序写进去的，框不会自己滚：一直看得到最后一行，说完的那次也算
  const speaking = useRef(false);
  useLayoutEffect(() => {
    if (phase || speaking.current) box.current!.scrollTop = box.current!.scrollHeight;
    speaking.current = phase !== null;
  }, [phase, draft.text]);
  const submit = () => {
    const text = draft.text.trim();
    if (!text || streaming || noCredits || phase) return;
    if (text.length > 500) return setWarning('tooLong');
    setDraft(NOTHING);
    setWarning(undefined);
    warmUp();
    void send(text, context, draft.spoken);
  };
  const mic = t(phase ? 'voiceFinish' : 'voiceStart');
  return (
    <>
      {warning && <div className="banner" role="status">{t(warning)}</div>}
      {phase && (
        <div className="row between recording">
          <span>{phase === 'asking' ? t('voiceAsking') : phase === 'finishing' ? t('voiceStatusProcessing') : <><i />{t('voiceRecording', { seconds })}</>}</span>
          <button type="button" className="link" onMouseDown={keepFocus} onClick={cancel}>{t('cancel')}</button>
        </div>
      )}
      <div className="composer">
        {canRecord() && (
          <button type="button" className={phase ? 'mic on' : 'mic'} aria-label={mic} title={mic} disabled={phase === 'finishing' || (noCredits && !phase)}
            onMouseDown={keepFocus} onClick={() => {
              toggle();
              if (phase && !touchOnly()) box.current!.focus(); // 说完了，用键盘的接着改，或者直接按回车发
            }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {phase ? <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /> : <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />}
            </svg>
          </button>
        )}
        {/* data-text 垫在输入框下面，把它撑到和内容一样高 */}
        <div className="grower" data-text={draft.text}>
          <textarea ref={box} rows={1} aria-label={hint} value={draft.text} disabled={noCredits} readOnly={phase !== null} placeholder={noCredits ? t('noCreditsHint') : hint}
            onChange={(e) => { setDraft({ text: e.target.value, spoken: draft.spoken && e.target.value !== '' }); setWarning(undefined); }}
            onKeyDown={(e) => {
              const enter = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
              if (!shouldSend(enter) || touchOnly()) return;
              e.preventDefault();
              submit();
            }} />
        </div>
        <button className="primary" disabled={streaming || noCredits || phase !== null} onMouseDown={keepFocus} onClick={submit}>{t('send')}</button>
      </div>
    </>
  );
}
