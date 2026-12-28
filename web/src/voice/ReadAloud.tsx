import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { canRead, isOn, stop, turnOff, turnOn } from './aloud';

// 朗读开关。离开聊天、切到别的标签页就不读了
export function ReadAloud() {
  const [on, setOn] = useState(isOn);
  const [none, setNone] = useState(false); // 这台设备没有能在本机读的声音
  useEffect(() => {
    const hide = () => { if (document.visibilityState !== 'visible') stop(); };
    const sync = () => { // 在并排的另一个窗口里开关过
      setOn(isOn());
      if (!isOn()) stop();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('storage', sync);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('storage', sync);
      stop();
    };
  }, []);
  if (!canRead()) return null;
  const toggle = async () => {
    if (on) turnOff();
    const now = !on && await turnOn();
    setOn(now);
    setNone(!on && !now);
  };
  return (
    <>
      <span role="status" className="weak">{none && t('readNoVoice')}</span>
      <button type="button" className="readaloud" aria-pressed={on} onClick={() => void toggle()}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={on ? 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11' : 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6'} />
        </svg>
        {t('readAloud')}
      </button>
    </>
  );
}
