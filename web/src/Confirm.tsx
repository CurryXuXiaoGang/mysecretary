import { Dialog } from './Dialog';
import { t } from './i18n';

export function Confirm(p: { title: string; body: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <p>{p.body}</p>
      <div className="actions">
        <button onClick={p.onClose} autoFocus>{t('cancel')}</button>
        <button className={p.danger ? 'error' : undefined} onClick={p.onConfirm}>{p.action}</button>
      </div>
    </Dialog>
  );
}
