import { useState } from 'react';
import { api } from '../api';
import { Dialog } from '../Dialog';
import { t } from '../i18n';
import { useAction } from './useAction';

type Props = { pluginId: string; onSuccess?: () => void };

// 「反映问题」弹窗和按钮，装了的市场插件才显示
export function ReportButton({ pluginId, onSuccess }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const { busy, run } = useAction();

  const submit = () => void run(async (live) => {
    setError('');
    try {
      await api(`/plugins/market/${encodeURIComponent(pluginId)}/report`, 'POST', { text });
      if (!live()) return;
      setOpen(false);
      setText('');
      onSuccess?.();
    } catch (e) {
      if (!live()) return;
      setError((e as Error).message);
      throw e; // let useAction record the error
    }
  });

  return (
    <>
      <button onClick={() => setOpen(true)}>{t('marketReport')}</button>
      {open && (
        <Dialog title={t('marketReport')} onClose={() => setOpen(false)}>
          <p style={{ margin: '8px 0', fontSize: 13, color: 'var(--text2)' }}>{t('marketReportHint')}</p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={200}
            rows={4}
            style={{ width: '100%', marginBottom: 8 }}
          />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button onClick={() => setOpen(false)}>{t('cancel')}</button>
            <button className="primary" disabled={!text.trim() || busy} onClick={submit}>{t('marketSubmitBtn')}</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
