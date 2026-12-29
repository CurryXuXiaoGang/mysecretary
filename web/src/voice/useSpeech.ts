import { useEffect, useRef, useState } from 'react';
import { DraftState, NOTHING } from '../chat/draft';
import { Key } from '../i18n';
import { hush } from './aloud';
import { Phase, speak, Speech, Trouble } from './speech';

const TROUBLES: Record<Trouble, Key> = {
  permission: 'voiceNotAllowed', noMic: 'voiceNoMic', busy: 'voiceErrorBusy', noSound: 'voiceErrorNoSound',
  unavailable: 'voiceErrorUnavailable', empty: 'voiceErrorEmpty', limit: 'voiceErrorLimit',
};
const DOUBLE = 500; // 隔这么近的两下是双击，算一下

// 说话：识别出的文字接在输入框原来的内容后面。phase 为空就是没在说；seconds 从真的开始录算起
export function useSpeech([draft, setDraft]: DraftState, warn: (key?: Key) => void) {
  const [phase, setPhase] = useState<Phase | null>(null);
  const [seconds, setSeconds] = useState(0);
  const speech = useRef<Speech | null>(null);
  const clicked = useRef(0);
  const before = useRef(draft); // 说之前框里的。说的时候框是只读的，只有清空测试数据会动它
  useEffect(() => { if (draft === NOTHING) before.current = NOTHING; }, [draft]);
  const start = () => {
    before.current = draft;
    const show = (said: string) => setDraft({ text: before.current.text + said, spoken: before.current.spoken || said !== '' });
    hush(true);
    warn();
    setPhase('asking');
    setSeconds(0);
    speech.current = speak({
      phase: setPhase,
      text: show,
      end(said, trouble) {
        speech.current = null;
        hush(false);
        setPhase(null);
        show(said);
        if (trouble) warn(TROUBLES[trouble]);
      },
    });
  };
  useEffect(() => {
    if (phase !== 'recording') return;
    const tick = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(tick);
  }, [phase]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== 'visible') speech.current?.hidden(); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      speech.current?.leave();
    };
  }, []);
  return {
    phase, seconds,
    // 返回这一下是不是「说完了」
    toggle(): boolean {
      const again = Date.now() - clicked.current < DOUBLE, was = speech.current;
      if (!again) {
        if (was) was.finish();
        else start();
      }
      clicked.current = Date.now(); // 做完再记：第一次打开声音，浏览器会把页面卡住半秒，排着队的第二下也得算双击
      return !again && was !== null;
    },
    cancel: () => speech.current?.cancel(),
  };
}
