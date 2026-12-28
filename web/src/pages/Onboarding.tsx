import { useState } from 'react';
import { record } from '../analytics/usage';
import { t } from '../i18n';
import { TimeRow } from '../TimeRow';
import { Settings as Patch } from '../types';

type Field = 'morningGreetingTime' | 'nightSummaryTime' | 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime';

// 默认值与手机端一致。时区不问：登录时已按浏览器时区同步
export function Onboarding({ save, onDone }: { save: (patch: Patch) => Promise<void>; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [times, setTimes] = useState<Record<Field, string>>({
    morningGreetingTime: '07:00', nightSummaryTime: '21:00', sleepStartTime: '23:00', sleepEndTime: '07:00',
    workStartTime: '09:00', workEndTime: '18:00',
  });
  const row = (field: Field, label: string) => (
    <TimeRow key={field} label={label} value={times[field]} save={(v) => setTimes((x) => ({ ...x, [field]: v }))} />
  );
  const finish = async () => {
    setBusy(true);
    setError('');
    try {
      await save({ ...times, onboardingCompleted: true });
      record('onboarding_step', { step: 'schedule', result: 'done' });
      onDone();
    } catch {
      setError(t('saveFailed'));
      setBusy(false);
    }
  };
  return (
    <div className="auth">
      <h2>{t(step === 0 ? 'greetingTitle' : 'scheduleTitle')}</h2>
      <p className="weak">{t(step === 0 ? 'greetingHint' : 'scheduleHint')}</p>
      <div className="card group">
        {step === 0
          ? [row('morningGreetingTime', t('morningTime')), row('nightSummaryTime', t('nightTime'))]
          : [row('sleepStartTime', t('sleepStart')), row('sleepEndTime', t('sleepEnd')),
            row('workStartTime', t('workStart')), row('workEndTime', t('workEnd'))]}
      </div>
      {step === 0
        ? <button className="primary" onClick={() => { record('onboarding_step', { step: 'greeting', result: 'done' }); setStep(1); }}>{t('next')}</button>
        : <button className="primary" disabled={busy} onClick={() => void finish()}>{t('finish')}</button>}
      <p className="error" role="alert">{error}</p>
    </div>
  );
}
