import { MouseEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Key, t } from '../i18n';
import { shouldSend } from '../shouldSend';
import { touchOnly } from '../touchOnly';
import { Context, Question } from '../types';
import { warmUp } from '../voice/aloud';
import { canRecord } from '../voice/recorder';
import { useSpeech } from '../voice/useSpeech';
import { DraftState, NOTHING } from './draft';
import { useChat } from './store';

// 按下按钮时不让它抢走光标：手机键盘不收起来，发完接着打
// oxlint-disable-next-line react/only-export-components
export const keepFocus = (e: MouseEvent) => e.preventDefault();

// question：插件在问的那句，下一句就是在回答它
export function Composer({ context, hint, draft: state, question, entry }: { context?: Context; hint: string; draft: DraftState; question?: Question; entry?: string }) {
  const { send, streaming, noCredits } = useChat();
  const [draft, setDraft] = state;
  const [warning, setWarning] = useState<Key>();
  const { phase, seconds, toggle, cancel } = useSpeech(state, setWarning);
  const box = useRef<HTMLTextAreaElement>(null), micButton = useRef<HTMLButtonElement>(null);
  // 识别出来的字是程序写进去的，框不会自己滚：一直看得到最后一行，说完的那次也算
  const speaking = useRef(false);
  useLayoutEffect(() => {
    if (phase || speaking.current) box.current!.scrollTop = box.current!.scrollHeight;
    speaking.current = phase !== null;
  }, [phase, draft.text]);
  // 别的页面刚写进来一句（插件详情页的「开始练」）：看得到最后一行；用键盘的把光标放到末尾，按回车就发。只有触屏的不放，键盘会挡住对话
  useLayoutEffect(() => {
    if (!draft.fresh) return;
    const el = box.current!;
    el.scrollTop = el.scrollHeight;
    if (!touchOnly()) {
      el.focus();
      el.setSelectionRange(draft.text.length, draft.text.length);
    }
    setDraft({ text: draft.text, spoken: draft.spoken });
  }, [draft, setDraft]);
  const submit = () => {
    const text = draft.text.trim();
    if (!text || streaming || noCredits || phase) return;
    if (text.length > 500) return setWarning('tooLong');
    setDraft(NOTHING);
    setWarning(undefined);
    warmUp();
    void send(text, context, draft.spoken, question, entry);
  };
  const mic = t(phase ? 'voiceFinish' : 'voiceStart');
  const doing = phase && t(phase === 'asking' ? 'voiceAsking' : phase === 'finishing' ? 'voiceStatusProcessing' : 'voiceRecordingNow');
  return (
    <>
      {/* 读屏软件念的：一直在，只换里面的字，新插进来的有的不念。秒数不念 */}
      <div role="status" className={warning ? 'banner' : 'unseen'}>{warning ? t(warning) : doing}</div>
      {phase && (
        <div className="row between recording">
          <span aria-hidden>{phase === 'recording' ? <><i />{t('voiceRecording', { seconds })}</> : doing}</span>
          <button type="button" className="link" onMouseDown={keepFocus} onClick={(e) => {
            const here = document.activeElement === e.currentTarget;
            flushSync(cancel);
            if (here) micButton.current!.focus(); // 用键盘取消的：按钮没了，光标回到麦克风
          }}>{t('cancel')}</button>
        </div>
      )}
      <div className="composer">
        {canRecord() && (
          <button type="button" ref={micButton} className={phase ? 'mic on' : 'mic'} aria-label={mic} title={mic} disabled={phase === 'finishing' || (noCredits && !phase)}
            onMouseDown={keepFocus} onKeyDown={(e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); /* 按住回车不放，只算一下 */ }} onClick={() => {
              if (toggle() && !touchOnly()) box.current!.focus(); // 说完了，用键盘的接着改，或者直接按回车发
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
              if (!shouldSend(enter) || touchOnly()) return; // 只有触屏的：回车就是换行，点「发送」才发
              e.preventDefault();
              if (!e.repeat) submit(); // 用回车点了「说完了」手还没松：光标已经在这里，别把刚说的发出去
            }} />
        </div>
        <button className="primary" disabled={streaming || noCredits || phase !== null} onMouseDown={keepFocus} onClick={submit}>{t('send')}</button>
      </div>
    </>
  );
}
